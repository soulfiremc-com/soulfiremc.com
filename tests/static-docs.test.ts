import { Record as EffectRecord } from "effect";
import { splitLocalePath } from "../src/lib/i18n";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { oramaStaticClient } from "fumadocs-core/search/client/orama-static";
import { fromJSON } from "seroval";
import { requestSite } from "./support/http";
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

void test(
  "docs navigation and search are served from static assets",
  { skip: !baseUrl, timeout: 30_000 },
  async () => {
    async function metadata(path: string) {
      const document = await requestSite(new URL(path, baseUrl));
      assert.equal(document.status, 200, path);
      const renderedPath = new URL(document.url).pathname;
      await document.body?.cancel();
      const { path: bare, locale } = splitLocalePath(renderedPath);
      const slugs =
        bare === "/docs"
          ? []
          : bare
              .slice("/docs/".length)
              .split("/")
              .map((segment) => decodeURIComponent(segment));
      const hash = JSON.stringify([locale, ...slugs])
        .replaceAll(/[/\\?%*:|"<>]/gu, "-")
        .replaceAll(/\s+/gu, "_");
      const key = createHash("sha1")
        .update(`docs-metadata__${hash}`)
        .digest("hex");
      const response = await requestSite(
        new URL(`/__tsr/staticServerFnCache/${key}.json`, baseUrl),
      );
      assert.equal(response.status, 200, path);
      assert.ok(
        response.headers.has("etag"),
        `Metadata is not a static asset: ${path}`,
      );
      const data = fromJSON<Metadata>(await response.json());
      assert.equal(data.result.url, path);
      assert.ok(data.result.title);
      return data.result;
    }

    const root = await metadata("/docs");
    const urls = collectUrls(root.pageTree);
    const guide = urls.find(
      (url) =>
        url.startsWith("/docs/") &&
        !url.startsWith("/docs/openapi") &&
        !/[?#]/u.test(url),
    );
    assert.ok(guide, "Documentation navigation must contain a guide");
    assert.equal((await metadata(guide)).type, "docs");
    const api = urls.find(
      (url) => url.startsWith("/docs/openapi/") && !/[?#]/u.test(url),
    );
    assert.ok(api, "Documentation navigation must contain API reference pages");
    assert.equal((await metadata(api)).type, "openapi");

    const index = await requestSite(new URL("/api/search", baseUrl));
    assert.equal(index.status, 200);
    assert.ok(index.headers.has("etag"), "Search index must be a static asset");
    assert.match(index.headers.get("content-type") ?? "", /application\/json/u);
    // oxlint-disable-next-line typescript/no-deprecated -- the site serves an Orama index; staticClient searches with ZBSearch
    const client = oramaStaticClient({
      from: new URL("/api/search", baseUrl).href,
      locale: "en",
    });
    const results = await client.search("server");
    assert.ok(results.length > 0);
    assert.ok(results.every((result) => result.url.startsWith("/docs")));
    for (const [locale, query] of [
      ["de", "Erste"],
      ["pl", "Pierwsze"],
      ["ru", "Подключите"],
    ] as const) {
      assert.equal(
        (await metadata(`/${locale}/docs/start-here/gui-mode`)).type,
        "docs",
      );
      assert.equal(
        (await metadata(`/${locale}/docs/server/docker`)).type,
        "docs",
      );
      // oxlint-disable-next-line typescript/no-deprecated -- the site serves an Orama index; staticClient searches with ZBSearch
      const localizedClient = oramaStaticClient({
        from: new URL(`/api/search-index/${locale}`, baseUrl).href,
        locale,
      });
      const localizedResults = await localizedClient.search(query);
      assert.ok(localizedResults.length > 0, locale);
      assert.ok(
        localizedResults.every((result) =>
          result.url.startsWith(`/${locale}/docs`),
        ),
        locale,
      );
    }
  },
);
