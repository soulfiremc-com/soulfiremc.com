import { Effect, Record as EffectRecord } from "effect";
import { getRenderedPageSitemap } from "../src/lib/sitemap";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { decodeDocsMeta } from "../scripts/lib/docs-meta";
import { effectTest } from "./effect-test";
import { defined } from "./support/defined";
import { decodeJsonRecord } from "./support/json";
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
  assert.deepEqual(docFileInfo("(main)/(automation)/sdk/index.ru.mdx"), {
    locale: "ru",
    path: "/docs/sdk",
    slugs: ["sdk"],
  });
  assert.deepEqual(docFileInfo("(main)/start-here/gui-mode.mdx"), {
    locale: "en",
    path: "/docs/start-here/gui-mode",
    slugs: ["start-here", "gui-mode"],
  });
});

const docsSource = Effect.gen(function* () {
  const root = join(process.cwd(), "content/docs");
  const entries: (
    | VirtualFile
    | { type: "meta-text"; path: string; text: string }
  )[] = [];
  function walk(directory: string) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.mdx?$/u.test(entry.name))
        entries.push({
          type: "page",
          path: relative(root, path),
          data: {
            title: /^title: (.+)$/mu.exec(readFileSync(path, "utf8"))?.[1],
          },
        });
      else if (/^meta(?:\.(de|pl|ru))?\.json$/u.test(entry.name))
        entries.push({
          type: "meta-text",
          path: relative(root, path),
          text: readFileSync(path, "utf8"),
        });
    }
  }
  walk(root);
  const files = yield* Effect.forEach(
    entries,
    (entry) =>
      entry.type === "meta-text"
        ? decodeDocsMeta(entry.text).pipe(
            Effect.map((data): VirtualFile => ({
              type: "meta",
              path: entry.path,
              data,
            })),
          )
        : Effect.succeed(entry),
    { concurrency: "unbounded" },
  );
  return loader({ baseUrl: "/docs", i18n, source: { files } });
});

effectTest(
  "Fumadocs resolves the translated onboarding and English fallback in each page tree",
  () =>
    Effect.gen(function* () {
      const source = yield* docsSource;
      for (const locale of locales) {
        for (const slugs of [[], ["start-here"], ["start-here", "gui-mode"]]) {
          const page = source.getPage(slugs, locale);
          assert.ok(page);
          assert.equal(docFileInfo(page.path).locale, locale);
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
        assert.equal(docFileInfo(fallback.path).locale, "en");
      }
    }),
);

const readMeta = (path: string) => decodeJsonRecord(readFileSync(path, "utf8"));

effectTest(
  "every titled docs folder has localized metadata with the English page order",
  () =>
    Effect.gen(function* () {
      const root = join(process.cwd(), "content/docs");
      function walk(directory: string) {
        const names = readdirSync(directory, { withFileTypes: true });
        if (names.some((entry) => entry.name === "meta.json")) {
          const { title, description, ...english } = readMeta(
            join(directory, "meta.json"),
          );
          for (const locale of locales.filter((value) => value !== "en")) {
            const file = join(directory, `meta.${locale}.json`);
            const label = relative(root, file);
            if (title === undefined) {
              assert.ok(
                !names.some((entry) => entry.name === `meta.${locale}.json`),
              );
              continue;
            }
            assert.ok(
              names.some((entry) => entry.name === `meta.${locale}.json`),
              `${label} is missing`,
            );
            const localized = readMeta(file);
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
            assert.deepEqual(
              structure,
              english,
              `${label} differs from English`,
            );
          }
        }
        for (const entry of names)
          if (entry.isDirectory()) walk(join(directory, entry.name));
      }
      walk(root);

      const folderNames: unknown[] = [];
      const collect = (nodes: Node[]) => {
        for (const node of nodes)
          if (node.type === "folder") {
            folderNames.push(node.name);
            collect(node.children);
          }
      };
      collect((yield* docsSource).getPageTree("de").children);
      assert.ok(folderNames.includes("Benutzerhandbuch"), String(folderNames));
      assert.ok(!folderNames.includes("User guide"));
    }),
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

void test("translation catalogs use stable keys and preserve English interpolation tokens", () => {
  const catalogs = ["de", "pl", "ru"].map(
    (locale) =>
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double implements only the members this test uses
      JSON.parse(
        readFileSync(`src/lib/messages/${locale}.json`, "utf8"),
      ) as Record<string, string>,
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
});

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
