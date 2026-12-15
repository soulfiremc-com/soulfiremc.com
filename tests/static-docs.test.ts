import { Effect, Layer, Record as EffectRecord } from "effect";
import { FetchHttpClient } from "effect/http";
import { Digest } from "effect/crypto";
import { splitLocalePath } from "../src/lib/i18n";
import assert from "node:assert/strict";
import { oramaStaticClient } from "fumadocs-core/search/client/orama-static";
import { fromJSON, type SerovalJSON } from "seroval";
import { readTestBody, effectTest } from "./effect-test";
import { requestSite } from "./support/http";
import { encodeJsonEffect } from "./support/json";
import { optionalEnv } from "./support/env";

const baseUrl = optionalEnv("SITE_TEST_URL");

type Metadata = {
  result: { url: string; title: string; type: string; pageTree: unknown };
};

function collectUrls(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => collectUrls(item));
  if (!value || typeof value !== "object") return [];
  const own =
    "url" in value && typeof value.url === "string" ? [value.url] : [];
  return [
    ...own,
    ...EffectRecord.values(value).flatMap((item) => collectUrls(item)),
  ];
}

/** Reads the prerendered docs metadata for a page from its static asset. */
const metadata = Effect.fn("metadata")(function* (path: string) {
  const document = yield* requestSite(new URL(path, baseUrl));
  assert.equal(document.status, 200, path);
  const renderedPath = new URL(document.url).pathname;
  yield* Effect.promise(() => document.body?.cancel() ?? Promise.resolve());
  const { path: bare, locale } = splitLocalePath(renderedPath);
  const slugs =
    bare === "/docs"
      ? []
      : bare
          .slice("/docs/".length)
          .split("/")
          .map((segment) => decodeURIComponent(segment));
  const json = yield* encodeJsonEffect([locale, ...slugs]);
  const hash = json.replaceAll(/[/\\?%*:|"<>]/gu, "-").replaceAll(/\s+/gu, "_");
  const digest = yield* Digest.Digest;
  const key = yield* digest.digestHex(
    Digest.sha1,
    new TextEncoder().encode(`docs-metadata__${hash}`),
  );
  const response = yield* requestSite(
    new URL(`/__tsr/staticServerFnCache/${key}.json`, baseUrl),
  );
  assert.equal(response.status, 200, path);
  assert.ok(
    response.headers.has("etag"),
    `Metadata is not a static asset: ${path}`,
  );
  const body = yield* readTestBody(() => response.json<SerovalJSON>());
  const data = fromJSON<Metadata>(body);
  assert.equal(data.result.url, path);
  assert.ok(data.result.title);
  return data.result;
});

/** Searches a static Orama index of the running site. */
const search = (index: string, locale: string, query: string) =>
  Effect.promise(() =>
    Promise.resolve(
      // oxlint-disable-next-line typescript/no-deprecated -- the site serves an Orama index; staticClient searches with ZBSearch
      oramaStaticClient({ from: new URL(index, baseUrl).href, locale }).search(
        query,
      ),
    ),
  );

(baseUrl ? effectTest : effectTest.skip)(
  "docs navigation and search are served from static assets",
  () =>
    Effect.gen(function* () {
      const root = yield* metadata("/docs");
      const urls = collectUrls(root.pageTree);
      const guide = urls.find(
        (url) =>
          url.startsWith("/docs/") &&
          !url.startsWith("/docs/openapi") &&
          !/[?#]/u.test(url),
      );
      assert.ok(guide, "Documentation navigation must contain a guide");
      const guidePage = yield* metadata(guide);
      assert.equal(guidePage.type, "docs");
      const api = urls.find(
        (url) => url.startsWith("/docs/openapi/") && !/[?#]/u.test(url),
      );
      assert.ok(
        api,
        "Documentation navigation must contain API reference pages",
      );
      const apiPage = yield* metadata(api);
      assert.equal(apiPage.type, "openapi");

      const index = yield* requestSite(new URL("/api/search", baseUrl));
      assert.equal(index.status, 200);
      assert.ok(
        index.headers.has("etag"),
        "Search index must be a static asset",
      );
      assert.match(
        index.headers.get("content-type") ?? "",
        /application\/json/u,
      );
      const results = yield* search("/api/search", "en", "server");
      assert.ok(results.length > 0);
      assert.ok(results.every((result) => result.url.startsWith("/docs")));
      for (const [locale, query] of [
        ["de", "Erste"],
        ["pl", "Pierwsze"],
        ["ru", "Подключите"],
      ] as const) {
        const guiMode = yield* metadata(`/${locale}/docs/start-here/gui-mode`);
        assert.equal(guiMode.type, "docs");
        const docker = yield* metadata(`/${locale}/docs/server/docker`);
        assert.equal(docker.type, "docs");
        const localizedResults = yield* search(
          `/api/search-index/${locale}`,
          locale,
          query,
        );
        assert.ok(localizedResults.length > 0, locale);
        assert.ok(
          localizedResults.every((result) =>
            result.url.startsWith(`/${locale}/docs`),
          ),
          locale,
        );
      }
    }),
  {
    layer: Layer.merge(FetchHttpClient.layer, Digest.layerWebCrypto),
    timeout: 30_000,
  },
);
