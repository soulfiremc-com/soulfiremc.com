import { Effect, Layer } from "effect";
import {
  deserializePageTree,
  type SerializedPageTree,
} from "fumadocs-core/source/client";
import { flattenTree } from "fumadocs-core/page-tree";
import { FetchHttpClient } from "effect/http";
import { Digest } from "effect/crypto";
import { splitLocalePath } from "../src/lib/i18n";
import assert from "node:assert/strict";
import { create, load, search as queryIndex, type RawData } from "zbsearch";
import { fromJSON, type SerovalJSON } from "seroval";
import { readTestBody, effectTest } from "./effect-test";
import { requestSite } from "./support/http";
import { encodeJsonEffect } from "./support/json";
import { optionalEnv } from "./support/env";

const baseUrl = optionalEnv("SITE_TEST_URL");

type Metadata = {
  result: {
    url: string;
    title: string;
    type: string;
    pageTree: SerializedPageTree;
  };
};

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

/** Use the same exported database as the browser, without a React component. */
const search = (index: string, query: string) =>
  Effect.gen(function* () {
    const response = yield* requestSite(new URL(index, baseUrl));
    assert.equal(response.status, 200);
    const data = yield* readTestBody(() => response.json<RawData>());
    const db = create({ schema: { content: "string", url: "string" } });
    load(db, data);
    const results = yield* Effect.promise(() =>
      Promise.resolve(queryIndex(db, { term: query, properties: ["content"] })),
    );
    return results.hits.map(({ document }) => document);
  });

(baseUrl ? effectTest : effectTest.skip)(
  "docs navigation and search are served from static assets",
  () =>
    Effect.gen(function* () {
      const root = yield* metadata("/docs");
      const urls = flattenTree(deserializePageTree(root.pageTree).children).map(
        (page) => page.url,
      );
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

      for (const path of ["", "/de", "/pl", "/ru"]) {
        const launcher = yield* metadata(
          `${path}/docs/troubleshooting/launcher`,
        );
        assert.equal(launcher.type, "docs");
        assert.equal(launcher.url, `${path}/docs/troubleshooting/launcher`);
      }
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
      const results = yield* search("/api/search", "server");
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
