import assert from "node:assert/strict";
import test from "node:test";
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
import { mockFetch, mockHttpClient } from "./support/http";

const getClientReleaseManifest = () =>
  Effect.runPromise(
    clientReleaseManifestEffect.pipe(Effect.provide(mockHttpClient)),
  );
const getServerVersion = () =>
  Effect.runPromise(serverVersionEffect.pipe(Effect.provide(mockHttpClient)));

await test("release requests retry transient failures and validate the manifest", async (t) => {
  let calls = 0;
  mockFetch(t, () => {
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

  assert.deepEqual(await getClientReleaseManifest(), {
    version: "2.10.2",
    pub_date: "2026-11-01",
  });
  assert.equal(calls, 2);
});

await test("malformed release data fails without retrying", async (t) => {
  for (const payload of [
    {},
    { version: 123 },
    { version: "  " },
    { version: "2.10.2", pub_date: 123 },
  ]) {
    const fetch = mockFetch(t, () => Promise.resolve(Response.json(payload)));
    await assert.rejects(getClientReleaseManifest(), { reason: "decode" });
    assert.equal(fetch.mock.callCount(), 1);
  }
});

await test("release requests preserve permanent HTTP errors and bound transient retries", async (t) => {
  const cases: [status: number, expectedCalls: number][] = [
    [404, 1],
    [429, 1],
    [503, 3],
  ];
  for (const [status, expectedCalls] of cases) {
    const fetch = mockFetch(t, () =>
      Promise.resolve(new Response(null, { status })),
    );
    await assert.rejects(getClientReleaseManifest(), {
      reason: "status",
      status,
    });
    assert.equal(fetch.mock.callCount(), expectedCalls);
  }
});

await test("server versions trim whitespace and preserve the empty-file fallback", async (t) => {
  const fetch = mockFetch(t, () => Promise.resolve(new Response(" 2.10.2\n")));
  assert.equal(await getServerVersion(), "2.10.2");
  fetch.mock.mockImplementation(() => Promise.resolve(new Response("\n")));
  assert.equal(await getServerVersion(), undefined);
});

await test("the latest release falls back to release page links when lookups fail", async (t) => {
  mockFetch(t, () => Promise.resolve(new Response(null, { status: 404 })));
  assert.deepEqual(
    await Effect.runPromise(
      latestReleaseEffect.pipe(Effect.provide(mockHttpClient)),
    ),
    {
      clientDownloads: createClientDownloads(null),
      releaseDate: null,
      releaseName: "latest",
      serverDownloads: createServerDownloads("latest"),
    },
  );
});

await test("the latest release uses the client version when the server version file is empty", async (t) => {
  mockFetch(t, (url) =>
    Promise.resolve(
      url.endsWith("latest.json")
        ? Response.json({ version: " 2.10.2 ", pub_date: " 2026-11-01 " })
        : new Response("\n"),
    ),
  );
  const release = await Effect.runPromise(
    latestReleaseEffect.pipe(Effect.provide(mockHttpClient)),
  );
  assert.equal(release.releaseName, "2.10.2");
  assert.equal(release.releaseDate, "2026-11-01");
  assert.deepEqual(release.serverDownloads, createServerDownloads("2.10.2"));
});
