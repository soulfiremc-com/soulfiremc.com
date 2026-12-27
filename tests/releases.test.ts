import assert from "node:assert/strict";
import { HttpClient } from "effect/http";
import { Cause, Effect, Exit } from "effect";
import {
  createClientDownloads,
  createServerDownloads,
} from "@/lib/download-links";
import {
  clientReleaseManifestEffect,
  latestReleaseEffect,
  serverVersionEffect,
} from "@/lib/releases";
import { effectTest, failTestPromise } from "./effect-test";
import { assertFails } from "./support/effect";
import { mockFetchScoped, mockHttpClient } from "./support/http";

// Each test sends release requests to its fetch mock.
const options = { layer: mockHttpClient };

effectTest(
  "release requests retry transient failures and validate the manifest",
  () =>
    Effect.gen(function* () {
      let calls = 0;
      yield* mockFetchScoped(() => {
        calls++;
        if (calls === 1)
          return Promise.resolve(new Response(null, { status: 503 }));
        return Promise.resolve(
          Response.json({
            version: "2.10.2",
            pub_date: "2026-11-01",
            notes: "Extra metadata",
          }),
        );
      });

      const manifest = yield* clientReleaseManifestEffect;
      assert.deepEqual(manifest, {
        version: "2.10.2",
        pub_date: "2026-11-01",
      });
      assert.equal(calls, 2);
    }),
  options,
);

effectTest(
  "malformed release data fails without retrying",
  () =>
    Effect.gen(function* () {
      for (const payload of [
        {},
        { version: 123 },
        { version: "  " },
        { version: "2.10.2/missing" },
        { version: "latest" },
        { version: "2.10.2", pub_date: 123 },
      ]) {
        const fetch = yield* mockFetchScoped(() =>
          Promise.resolve(Response.json(payload)),
        );
        yield* assertFails(clientReleaseManifestEffect, { reason: "decode" });
        assert.equal(fetch.mock.callCount(), 1);
      }
    }),
  options,
);

effectTest(
  "release requests preserve permanent HTTP errors and bound transient retries",
  () =>
    Effect.gen(function* () {
      const cases: [status: number, expectedCalls: number][] = [
        [404, 1],
        [429, 1],
        [503, 3],
      ];
      for (const [status, expectedCalls] of cases) {
        const fetch = yield* mockFetchScoped(() =>
          Promise.resolve(new Response(null, { status })),
        );
        yield* assertFails(clientReleaseManifestEffect, {
          reason: "status",
          status,
        });
        assert.equal(fetch.mock.callCount(), expectedCalls);
      }
    }),
  options,
);

effectTest(
  "server versions trim whitespace and preserve the empty-file fallback",
  () =>
    Effect.gen(function* () {
      const fetch = yield* mockFetchScoped(() =>
        Promise.resolve(new Response(" 2.10.2\n")),
      );
      const trimmed = yield* serverVersionEffect;
      assert.equal(trimmed, "2.10.2");
      fetch.mock.mockImplementation(() => Promise.resolve(new Response("\n")));
      const empty = yield* serverVersionEffect;
      assert.equal(empty, undefined);
    }),
  options,
);

effectTest(
  "the latest release falls back to release page links when lookups fail",
  () =>
    Effect.gen(function* () {
      yield* mockFetchScoped(() =>
        Promise.resolve(new Response(null, { status: 404 })),
      );
      const release = yield* latestReleaseEffect;
      assert.deepEqual(release, {
        clientDownloads: createClientDownloads(null),
        releaseDate: null,
        releaseName: "latest",
        serverDownloads: createServerDownloads("latest"),
      });
    }),
  options,
);

effectTest(
  "an empty server pin never borrows the client version",
  () =>
    Effect.gen(function* () {
      yield* mockFetchScoped((url) =>
        Promise.resolve(
          url.endsWith("latest.json")
            ? Response.json({ version: " 2.10.2 ", pub_date: " 2026-11-01 " })
            : new Response("\n"),
        ),
      );
      const release = yield* latestReleaseEffect;
      assert.equal(release.releaseName, "2.10.2");
      assert.equal(release.releaseDate, "2026-11-01");
      assert.deepEqual(
        release.serverDownloads,
        createServerDownloads("latest"),
      );
      assert.deepEqual(
        release.clientDownloads,
        createClientDownloads({ version: "2.10.2" }),
      );
    }),
  options,
);

effectTest(
  "an invalid or unavailable server pin keeps the desktop build usable",
  () =>
    Effect.gen(function* () {
      for (const status of [200, 404]) {
        yield* mockFetchScoped((url) =>
          Promise.resolve(
            url.endsWith("latest.json")
              ? Response.json({ version: "2.10.9" })
              : new Response("<html>Unavailable</html>", { status }),
          ),
        );
        const release = yield* latestReleaseEffect;
        assert.deepEqual(
          release.serverDownloads,
          createServerDownloads("latest"),
        );
        assert.equal(release.releaseName, "2.10.9");
      }
    }),
  options,
);

effectTest(
  "the server and desktop releases resolve independently",
  () =>
    Effect.gen(function* () {
      for (const client of ["2.10.9", "invalid"]) {
        yield* mockFetchScoped((url) =>
          Promise.resolve(
            url.endsWith("latest.json")
              ? Response.json({ version: client })
              : new Response("2.11.0\n"),
          ),
        );
        const release = yield* latestReleaseEffect;
        assert.deepEqual(
          release.serverDownloads,
          createServerDownloads("2.11.0"),
        );
        assert.deepEqual(
          release.clientDownloads,
          createClientDownloads(
            client === "invalid" ? null : { version: client },
          ),
        );
      }
    }),
  options,
);

effectTest("interrupted release lookups preserve cancellation", () =>
  Effect.gen(function* () {
    const exit = yield* latestReleaseEffect.pipe(
      Effect.provideService(
        HttpClient.HttpClient,
        HttpClient.make(() => Effect.interrupt),
      ),
      Effect.exit,
    );
    assert.ok(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause));
  }),
);

effectTest(
  "transport failures still use the release page after retries",
  () =>
    Effect.gen(function* () {
      yield* mockFetchScoped(() => failTestPromise(new Error("offline")));
      const release = yield* latestReleaseEffect;
      assert.equal(release.releaseName, "latest");
      assert.deepEqual(release.clientDownloads, createClientDownloads(null));
    }),
  options,
);

effectTest("defects during release lookup propagate to the caller", () =>
  assertFails(
    latestReleaseEffect.pipe(
      Effect.provideService(
        HttpClient.HttpClient,
        HttpClient.make(() => Effect.sync(() => assert.fail("broken client"))),
      ),
    ),
    /broken client/u,
  ),
);
