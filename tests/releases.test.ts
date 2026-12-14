import assert from "node:assert/strict";
import { Effect } from "effect";
import {
  createClientDownloads,
  createServerDownloads,
} from "@/lib/download-links";
import {
  clientReleaseManifestEffect,
  latestReleaseEffect,
  serverVersionEffect,
} from "@/lib/releases";
import { effectTest } from "./effect-test";
import { assertFails } from "./support/effect";
import { mockFetchScoped, mockHttpClient } from "./support/http";

const getClientReleaseManifest = () =>
  clientReleaseManifestEffect.pipe(Effect.provide(mockHttpClient));
const getServerVersion = () =>
  serverVersionEffect.pipe(Effect.provide(mockHttpClient));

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

      assert.deepEqual(yield* getClientReleaseManifest(), {
        version: "2.10.2",
        pub_date: "2026-11-01",
      });
      assert.equal(calls, 2);
    }),
);

effectTest("malformed release data fails without retrying", () =>
  Effect.gen(function* () {
    for (const payload of [
      {},
      { version: 123 },
      { version: "  " },
      { version: "2.10.2", pub_date: 123 },
    ]) {
      const fetch = yield* mockFetchScoped(() =>
        Promise.resolve(Response.json(payload)),
      );
      yield* assertFails(getClientReleaseManifest(), { reason: "decode" });
      assert.equal(fetch.mock.callCount(), 1);
    }
  }),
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
        yield* assertFails(getClientReleaseManifest(), {
          reason: "status",
          status,
        });
        assert.equal(fetch.mock.callCount(), expectedCalls);
      }
    }),
);

effectTest(
  "server versions trim whitespace and preserve the empty-file fallback",
  () =>
    Effect.gen(function* () {
      const fetch = yield* mockFetchScoped(() =>
        Promise.resolve(new Response(" 2.10.2\n")),
      );
      assert.equal(yield* getServerVersion(), "2.10.2");
      fetch.mock.mockImplementation(() => Promise.resolve(new Response("\n")));
      assert.equal(yield* getServerVersion(), undefined);
    }),
);

effectTest(
  "the latest release falls back to release page links when lookups fail",
  () =>
    Effect.gen(function* () {
      yield* mockFetchScoped(() =>
        Promise.resolve(new Response(null, { status: 404 })),
      );
      assert.deepEqual(
        yield* latestReleaseEffect.pipe(Effect.provide(mockHttpClient)),
        {
          clientDownloads: createClientDownloads(null),
          releaseDate: null,
          releaseName: "latest",
          serverDownloads: createServerDownloads("latest"),
        },
      );
    }),
);

effectTest(
  "the latest release uses the client version when the server version file is empty",
  () =>
    Effect.gen(function* () {
      yield* mockFetchScoped((url) =>
        Promise.resolve(
          url.endsWith("latest.json")
            ? Response.json({ version: " 2.10.2 ", pub_date: " 2026-11-01 " })
            : new Response("\n"),
        ),
      );
      const release = yield* latestReleaseEffect.pipe(
        Effect.provide(mockHttpClient),
      );
      assert.equal(release.releaseName, "2.10.2");
      assert.equal(release.releaseDate, "2026-11-01");
      assert.deepEqual(
        release.serverDownloads,
        createServerDownloads("2.10.2"),
      );
    }),
);
