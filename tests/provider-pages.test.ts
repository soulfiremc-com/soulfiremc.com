import assert from "node:assert/strict";
import { Effect, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { readTestBody, effectTest } from "./effect-test";
import { defined } from "./support/defined";
import { requestSite } from "./support/http";
import { decodeJsonRecordEffect } from "./support/json";
import { localizePath, locales } from "@/lib/i18n";
import { translate } from "@/lib/messages";
import { optionalEnv } from "./support/env";

const baseUrl = optionalEnv("SITE_TEST_URL");
const decodeFaqPage = Schema.decodeUnknownEffect(
  Schema.Struct({
    inLanguage: Schema.String,
    mainEntity: Schema.Array(
      Schema.Struct({ acceptedAnswer: Schema.Struct({ text: Schema.String }) }),
    ),
  }),
);

const host = "https://soulfiremc.com";

function attribute(tag: string, name: string) {
  return new RegExp(`\\b${name}="([^"]*)"`, "iu").exec(tag)?.[1];
}

/** Requests a page from the running site. */
const request = (path: string, init?: { redirect?: RequestRedirect }) =>
  requestSite(new URL(path, baseUrl), init);

(baseUrl ? effectTest : effectTest.skip)(
  "provider pages serve localized content, canonical metadata and reciprocal language links",
  () =>
    Effect.gen(function* () {
      for (const locale of locales)
        for (const kind of ["accounts", "proxies"] as const) {
          const slug = kind === "accounts" ? "localts" : "webshare";
          for (const suffix of ["", `/${slug}`]) {
            const path = localizePath(`/get-${kind}${suffix}`, locale);
            const response = yield* request(path);
            assert.equal(response.status, 200, path);
            const html = yield* readTestBody(() => response.text());
            assert.equal(
              attribute(/<html\b[^>]*>/u.exec(html)?.[0] ?? "", "lang"),
              locale,
              path,
            );
            const links = html.match(/<link\b[^>]*>/gu) ?? [];
            const canonical = links.find(
              (tag) => attribute(tag, "rel") === "canonical",
            );
            assert.equal(
              attribute(canonical ?? "", "href"),
              `${host}${path}`,
              path,
            );
            const alternates = links.filter(
              (tag) =>
                attribute(tag, "rel") === "alternate" &&
                attribute(tag, "hreflang"),
            );
            assert.equal(alternates.length, 5, path);
            for (const lang of [...locales, "x-default"]) {
              const link = alternates.find(
                (tag) => attribute(tag, "hreflang") === lang,
              );
              assert.equal(
                attribute(link ?? "", "href"),
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double implements only the members this test uses
                `${host}${localizePath(`/get-${kind}${suffix}`, lang === "x-default" ? "en" : (lang as typeof locale))}`,
              );
            }
            const meta = html.match(/<meta\b[^>]*>/gu) ?? [];
            const image = meta.find(
              (tag) => attribute(tag, "property") === "og:image",
            );
            const imagePath = suffix
              ? `/og/${kind}/${locale === "en" ? "" : `${locale}/`}${slug}/image.webp`
              : `/og/site/${locale === "en" ? "" : `${locale}/`}get-${kind}/image.webp`;
            assert.equal(
              attribute(image ?? "", "content"),
              `${host}${imagePath}`,
              path,
            );
            assert.ok(
              html.includes(
                translate(
                  locale,
                  suffix ? "reviews.ratingsReviews" : "faq.title",
                ),
              ),
              path,
            );
            assert.ok(
              html.includes(translate(locale, "payments.payments")),
              path,
            );
            const schema = yield* Effect.forEach(
              html.matchAll(
                /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gu,
              ),
              (match) => decodeJsonRecordEffect(defined(match[1])),
              { concurrency: 1 },
            );
            const page = schema.find(
              (data) =>
                data["@type"] === (suffix ? "WebPage" : "CollectionPage"),
            );
            assert.equal(page?.["inLanguage"], locale, path);
            assert.equal(page["url"], `${host}${path}`, path);
            if (!suffix) {
              const faq = yield* decodeFaqPage(
                schema.find((data) => data["@type"] === "FAQPage"),
              );
              assert.equal(faq.inLanguage, locale, path);
              assert.ok(
                defined(faq.mainEntity[0]).acceptedAnswer.text.includes(
                  localizePath(`/docs/how-to/import-${kind}`, locale),
                ),
              );
            }
          }
        }
      const english = yield* request("/en/get-accounts?sort=best-rated", {
        redirect: "manual",
      });
      assert.equal(english.status, 308);
      assert.equal(
        english.headers.get("location"),
        "/get-accounts?sort=best-rated",
      );
      const missing = yield* request("/pl/get-proxies/not-a-real-provider");
      assert.equal(missing.status, 404);
    }),
  { layer: FetchHttpClient.layer, timeout: 60_000 },
);
