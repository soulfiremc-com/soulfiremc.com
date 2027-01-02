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
import { load, search as queryIndex, type RawData } from "zbsearch";
import { createDocsSearchIndex } from "../src/lib/docs/search-client";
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
const loadIndex = (index: string) =>
  Effect.gen(function* () {
    const response = yield* requestSite(new URL(index, baseUrl));
    assert.equal(response.status, 200);
    const data = yield* readTestBody(() => response.json<RawData>());
    const db = createDocsSearchIndex();
    load(db, data);
    return (query: string) =>
      Effect.promise(() =>
        Promise.resolve(
          queryIndex(db, {
            term: query,
            mode: "fulltext",
            properties: ["content"],
            limit: 60,
            groupBy: { properties: ["page_id"], maxResult: 8 },
          }),
        ),
      ).pipe(
        Effect.map(
          (result) => result.groups?.map((group) => group.values[0]) ?? [],
        ),
      );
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

      for (const locale of ["de", "pl", "ru"]) {
        const response: Response = yield* requestSite(
          new URL(`/${locale}${api}?example=1`, baseUrl),
          { redirect: "manual" },
        );
        assert.equal(response.status, 308);
        assert.equal(
          response.headers.get("location"),
          new URL(`${api}?example=1`, baseUrl).href,
        );
      }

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
      for (const [locale, query] of [
        ["en", "server"],
        ["de", "Erste"],
        ["pl", "Pierwsze"],
        ["ru", "Подключите"],
      ] as const) {
        const prefix = locale === "en" ? "" : `/${locale}`;
        const guiMode = yield* metadata(`${prefix}/docs/start-here/gui-mode`);
        assert.equal(guiMode.type, "docs");
        const docker = yield* metadata(`${prefix}/docs/server/docker`);
        assert.equal(docker.type, "docs");
        const search = yield* loadIndex(
          locale === "en" ? "/api/search" : `/api/search-index/${locale}`,
        );
        const localizedResults = yield* search(query);
        assert.ok(localizedResults.length > 0, locale);
        assert.ok(
          localizedResults.every(
            (result) =>
              typeof result === "string" &&
              (result.startsWith(`${prefix}/docs`) ||
                result.startsWith("/docs/openapi/")),
          ),
          locale,
        );
        for (const [term, path] of [
          ["Windows", "start-here/windows"],
          ["Linux", "start-here/linux"],
          ["WebDAV", "how-to/webdav"],
          ["Docker", "server/docker"],
          ["getBotList", "openapi/botservice/getBotList"],
        ] as const) {
          const hits = yield* search(term);
          assert.equal(
            hits[0],
            path.startsWith("openapi/")
              ? `/docs/${path}`
              : `${prefix}/docs/${path}`,
            `${locale} ${term}`,
          );
        }
      }
    }),
  {
    layer: Layer.merge(FetchHttpClient.layer, Digest.layerWebCrypto),
    timeout: 30_000,
  },
);
