import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  Effect,
  FileSystem,
  Path,
  Record as EffectRecord,
  Schema,
  Result,
} from "effect";
import { getRenderedPageSitemap } from "../src/lib/sitemap";
import assert from "node:assert/strict";
import test from "node:test";
import { decodeDocsMeta } from "../scripts/lib/docs-meta";
import { effectTest } from "./effect-test";
import { defined } from "./support/defined";
import { readJsonRecord, readText } from "./support/files";
import { loader, type VirtualFile } from "fumadocs-core/source";
import type { Node } from "fumadocs-core/page-tree";
import {
  docFileInfo,
  formatEuro,
  formatLocaleDate,
  hrefPath,
  i18n,
  locales,
  localeDestination,
  localizeHref,
  localizePath,
  splitLocalePath,
} from "../src/lib/i18n";
import { getSitemapLocalization } from "../src/lib/localized-sitemap";
import { isMessageKey, resolveMessage, translate } from "../src/lib/messages";
import en from "../src/lib/messages/en.json";
import { fumadocsMessages } from "../src/lib/messages/fumadocs";
import { getCanonicalLinks, getPageMeta } from "../src/lib/seo";

void test("locale links preserve download choices and anchors without changing service URLs", () => {
  assert.equal(
    localizePath("/download?os=macos&cpu=arm64#build", "pl"),
    "/pl/download?os=macos&cpu=arm64#build",
  );
  assert.equal(
    localizePath("/ru/download?os=linux", "en"),
    "/download?os=linux",
  );
  assert.equal(localizePath("/", "de"), "/de");
  for (const href of [
    "/api/search",
    "/admin",
    "/admin/users",
    "/blog",
    "/privacy-policy",
    "https://example.com/docs",
    "//example.com/docs",
  ]) {
    assert.equal(localizeHref(href, "ru"), href);
  }
  assert.equal(
    localizeHref("/docs/start-here#1-install-the-app", "de"),
    "/de/docs/start-here#1-install-the-app",
  );
  assert.equal(localeDestination("/blog?tag=release", "pl"), "/pl");
  assert.equal(
    localizeHref("/auth/sign-in?redirectTo=%2Fget-accounts#reviews", "de"),
    "/auth/sign-in?redirectTo=%2Fget-accounts#reviews",
  );
  assert.equal(localizeHref("/account/security", "ru"), "/account/security");
  for (const path of [
    "/get-accounts",
    "/get-accounts/localts",
    "/get-proxies",
    "/get-proxies/webshare",
  ]) {
    const href = `${path}?sort=best-rated#reviews`;
    assert.equal(localizeHref(href, "ru"), `/ru${href}`);
    assert.equal(localeDestination(`/de${href}`, "pl"), `/pl${href}`);
    assert.equal(localeDestination(`/de${href}`, "en"), href);
    assert.equal(
      getCanonicalLinks(path, "pl").filter((link) => "hrefLang" in link).length,
      5,
    );
    assert.equal(getSitemapLocalization(`/ru${path}`, {}).exclude, false);
    assert.equal(
      getSitemapLocalization(`/ru${path}`, {}).alternateRefs?.length,
      5,
    );
  }
  assert.deepEqual(splitLocalePath("/pl/docs/"), {
    locale: "pl",
    path: "/docs",
  });
});

void test("doc filenames strip grouping folders and locale suffixes from URLs", () => {
  assert.deepEqual(
    docFileInfo("(main)/(automation)/sdk/index.ru.mdx"),
    Result.succeed({
      locale: "ru",
      path: "/docs/sdk",
      slugs: ["sdk"],
    }),
  );
  assert.deepEqual(
    docFileInfo("(main)/start-here/gui-mode.mdx"),
    Result.succeed({
      locale: "en",
      path: "/docs/start-here/gui-mode",
      slugs: ["start-here", "gui-mode"],
    }),
  );
});

void test("the docs index reports the offending path for a non-Markdown file", () => {
  assert.deepEqual(
    docFileInfo("sdk/meta.json"),
    Result.fail("Invalid documentation file: sdk/meta.json"),
  );
});

const decodeCatalog = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
);

const docsSource = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve("content/docs");
  const names = yield* fs.readDirectory(root, { recursive: true });
  const files = yield* Effect.forEach(
    names,
    (name) => {
      const base = path.basename(name);
      const file = path.join(root, name);
      if (/\.mdx?$/u.test(base))
        return fs.readFileString(file).pipe(
          Effect.map((text): VirtualFile[] => [
            {
              type: "page",
              path: name,
              data: { title: /^title: (.+)$/mu.exec(text)?.[1] },
            },
          ]),
        );
      if (/^meta(?:\.(de|pl|ru))?\.json$/u.test(base))
        return fs.readFileString(file).pipe(
          Effect.flatMap(decodeDocsMeta),
          Effect.map((data): VirtualFile[] => [
            { type: "meta", path: name, data },
          ]),
        );
      return Effect.succeed([]);
    },
    { concurrency: "unbounded" },
  );
  return loader({ baseUrl: "/docs", i18n, source: { files: files.flat() } });
});

effectTest(
  "Fumadocs resolves the translated onboarding and English fallback in each page tree",
  () =>
    Effect.gen(function* () {
      const source = yield* docsSource;
      for (const locale of locales) {
        for (const slugs of [
          [],
          ["start-here"],
          ...["gui-mode", "windows", "macos", "linux"].map((name) => [
            "start-here",
            name,
          ]),
          ["troubleshooting", "launcher"],
        ]) {
          const page = source.getPage(slugs, locale);
          assert.ok(page);
          assert.equal(
            (yield* Effect.fromResult(docFileInfo(page.path))).locale,
            locale,
          );
          assert.equal(
            page.url,
            localizePath(
              `/docs/${slugs.join("/")}`.replace(/\/$/u, ""),
              locale,
            ),
          );
          assert.ok(source.getPageTree(locale).children.length);
        }
        const fallback = source.getPage(["server", "docker"], locale);
        assert.ok(fallback);
        assert.equal(
          (yield* Effect.fromResult(docFileInfo(fallback.path))).locale,
          "en",
        );
      }
    }),
  { layer: NodeServices.layer },
);

effectTest(
  "every titled docs folder has localized metadata with the English page order",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = path.resolve("content/docs");
      const listing = yield* fs.readDirectory(root, { recursive: true });
      const names = new Set(listing);
      for (const name of names) {
        if (path.basename(name) !== "meta.json") continue;
        const directory = path.dirname(name);
        const { title, description, ...english } = yield* readJsonRecord(
          path.join(root, name),
        );
        for (const locale of locales.filter((value) => value !== "en")) {
          const label = path.join(directory, `meta.${locale}.json`);
          if (title === undefined) {
            assert.ok(!names.has(label));
            continue;
          }
          assert.ok(names.has(label), `${label} is missing`);
          const localized = yield* readJsonRecord(path.join(root, label));
          assert.equal(typeof localized["title"], "string", `${label} title`);
          assert.equal(
            localized["description"] === undefined,
            description === undefined,
            `${label} description`,
          );
          const {
            title: _title,
            description: _description,
            ...structure
          } = localized;
          assert.deepEqual(structure, english, `${label} differs from English`);
        }
      }

      const folderNames: unknown[] = [];
      const collect = (nodes: Node[]) => {
        for (const node of nodes)
          if (node.type === "folder") {
            folderNames.push(node.name);
            collect(node.children);
          }
      };
      const source = yield* docsSource;
      collect(source.getPageTree("de").children);
      assert.ok(folderNames.includes("Benutzerhandbuch"), String(folderNames));
      assert.ok(!folderNames.includes("User guide"));
    }),
  { layer: NodeServices.layer },
);

void test("canonical and reciprocal hreflang links omit query data and use English x-default", () => {
  for (const locale of locales) {
    const links = getCanonicalLinks("/download?os=linux#build", locale);
    assert.equal(
      links.find((link) => link.rel === "canonical")?.href,
      `https://soulfiremc.com${localizePath("/download", locale)}`,
    );
    const alternatives = links.filter((link) => "hrefLang" in link);
    assert.equal(alternatives.length, 5);
    assert.equal(
      alternatives.find((link) => link.hrefLang === "x-default")?.href,
      "https://soulfiremc.com/download",
    );
    assert.ok(alternatives.every((link) => !/[?#]/u.test(link.href)));
  }
  const fallback = getCanonicalLinks("/ru/docs/server/docker", "en", ["en"]);
  assert.deepEqual(fallback, [
    { rel: "canonical", href: "https://soulfiremc.com/docs/server/docker" },
  ]);
});

void test("localized metadata includes translated titles, descriptions and OG locale", () => {
  for (const locale of ["de", "pl", "ru"] as const) {
    const meta = getPageMeta({
      title: translate(locale, "download.title"),
      description: translate(locale, "download.meta.description"),
      path: "/download",
      locale,
    });
    assert.equal(defined(meta[0]).title, translate(locale, "download.title"));
    assert.notEqual(
      meta.find((value) => value.name === "description")?.content,
      "Pick your OS and CPU to grab the right SoulFire build.",
    );
    assert.equal(
      meta.find((value) => value.property === "og:url")?.content,
      `https://soulfiremc.com/${locale}/download`,
    );
    assert.equal(
      meta.find((value) => value.property === "og:image")?.content,
      `https://soulfiremc.com/og/site/${locale}/download/image.webp`,
    );
  }
});

void test("sitemap excludes fallback clones and advertises only real translations", () => {
  const docs = {
    "/docs": [...locales],
    "/docs/server/docker": ["en" as const],
  };
  for (const locale of locales) {
    const result = getSitemapLocalization(localizePath("/docs", locale), docs);
    assert.equal(result.exclude, false);
    assert.equal(result.alternateRefs?.length, 5);
  }
  assert.equal(
    getSitemapLocalization("/ru/docs/server/docker", docs).exclude,
    true,
  );
  assert.equal(
    getSitemapLocalization("/docs/server/docker", docs).alternateRefs,
    undefined,
  );
});

effectTest(
  "translation catalogs use stable keys and preserve English interpolation tokens",
  () =>
    Effect.gen(function* () {
      const catalogs = yield* Effect.forEach(
        ["de", "pl", "ru"],
        (locale) =>
          readText(`src/lib/messages/${locale}.json`).pipe(
            Effect.flatMap(decodeCatalog),
          ),
        { concurrency: "unbounded" },
      );
      for (const catalog of catalogs) {
        assert.deepEqual(
          EffectRecord.keys(catalog).toSorted(),
          EffectRecord.keys(defined(catalogs[0])).toSorted(),
        );
        for (const [key, value] of EffectRecord.toEntries(catalog)) {
          assert.ok(isMessageKey(key), key);
          assert.match(key, /^[a-z][a-zA-Z0-9-]*(\.[a-zA-Z0-9-]+)+$/u);
          assert.ok(value.trim());
          assert.deepEqual(
            (en[key].match(/\{\w+\}/gu) ?? []).toSorted(),
            (value.match(/\{\w+\}/gu) ?? []).toSorted(),
            key,
          );
        }
      }
      // Brand and service names are the only values that may use the English text.
      const untranslated = /^(common\.brand|social\.[a-z]+)$/u;
      for (const [index, catalog] of catalogs.entries()) {
        assert.deepEqual(
          EffectRecord.keys(en).filter(
            (key) => !(key in catalog) && !untranslated.test(key),
          ),
          [],
          defined(["de", "pl", "ru"][index]),
        );
      }
      assert.equal(
        translate("pl", "download.downloadFor", { os: "Linux" }),
        "Pobierz dla Linux",
      );
    }),
  { layer: NodeServices.layer },
);

void test("translation keys resolve in English and fall back without displaying identifiers", () => {
  assert.equal(translate("en", "footer.discordHelp"), "Get help on Discord");
  assert.equal(translate("de", "social.github"), "GitHub");
  assert.equal(isMessageKey("Get help on Discord"), false);
  assert.equal(isMessageKey("constructor"), false);
  assert.equal(isMessageKey("toString"), false);
  assert.equal(isMessageKey("footer.discordHelp"), true);
  assert.equal(resolveMessage("de", "Localts"), "Localts");
  assert.equal(resolveMessage("ru", "$4.50"), "$4.50");
  assert.equal(resolveMessage("de", "common.free"), "Kostenlos");
});

void test("locale dates use the page language and UTC calendar day", () => {
  const date = "2026-11-09T23:30:00.000Z";
  assert.equal(formatLocaleDate(date, "en"), "November 9, 2026");
  assert.equal(formatLocaleDate(date, "de"), "9. November 2026");
  assert.equal(formatLocaleDate(date, "pl"), "9 listopada 2026");
  assert.equal(formatLocaleDate(date, "ru"), "9 ноября 2026 г.");
});

void test("euro prices follow each language's symbol position", () => {
  assert.equal(formatEuro(5, "en"), "€5");
  assert.equal(formatEuro(5, "de"), "5\u00A0€");
  assert.equal(formatEuro(0, "pl"), "0\u00A0€");
  assert.equal(formatEuro(5, "ru"), "5\u00A0€");
});

void test("Fumadocs external identifiers map to application keys", () => {
  const messages = fumadocsMessages("de");
  assert.equal(messages["Search(search dialog)"], "Suchen");
  assert.equal(
    messages["Copied Anchor Link(heading anchor)(aria-label)"],
    "Abschnittslink kopiert",
  );
  assert.equal(messages["Skip to Content(skip link)"], "Zum Inhalt springen");
  assert.equal(
    fumadocsMessages("pl")[
      "Search failed, showing results for {query}(search dialog)"
    ],
    "Wyszukiwanie nie powiodło się, wyświetlane są wyniki dla {query}",
  );
  assert.equal(
    messages["Choose a language(language switcher)"],
    translate("de", "docs.chooseALanguage"),
  );
});

void test("localized sitemap keeps canonical checks and English page priorities", () => {
  const host = "https://soulfiremc.com";
  assert.deepEqual(
    getRenderedPageSitemap(
      "/de/download",
      '<head><link rel="canonical" href="https://soulfiremc.com/de/download" /></head>',
      host,
    ),
    { exclude: false, priority: 0.9, changefreq: "daily" },
  );
  assert.deepEqual(
    getRenderedPageSitemap(
      "/ru/docs/server/docker",
      '<head><link rel="canonical" href="https://soulfiremc.com/docs/server/docker" /></head>',
      host,
    ),
    { exclude: true },
  );
});

void test("hrefPath drops the query string and fragment", () => {
  assert.equal(hrefPath("/docs/install?tab=linux#setup"), "/docs/install");
  assert.equal(hrefPath("/pricing#plans?x"), "/pricing");
  assert.equal(hrefPath("/download"), "/download");
  assert.equal(hrefPath("?only=query"), "");
});

void test("API references share an English URL across locales", () => {
  for (const locale of locales) {
    assert.equal(
      localizeHref("/ru/docs/openapi/foo/bar?q=1#response", locale),
      "/docs/openapi/foo/bar?q=1#response",
    );
    assert.equal(localizePath("/docs/openapi", locale), "/docs/openapi");
  }
  assert.equal(
    localizeHref("/docs/openapi-tools", "de"),
    "/de/docs/openapi-tools",
  );
});
