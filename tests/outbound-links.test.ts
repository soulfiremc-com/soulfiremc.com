import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { Effect, Record as EffectRecord } from "effect";
import { Miniflare } from "miniflare";
import { Database, database as requestDatabase } from "@/lib/database";
import { runWithD1Database } from "@/lib/db";
import {
  getOutboundClickDailyCounts,
  isSameSiteRequest,
  parseOutboundClick,
  recordOutboundClick,
} from "@/lib/outbound-click-count";
import {
  buildOutboundLinkClickedProperties,
  partnerLinkProps,
} from "@/lib/outbound-links";
import { runEffectTest } from "./effect-test";
import { defined } from "./support/defined";

const locales = ["en", "de", "pl", "ru"];

/** The dataset a browser builds from the link's `data-*` attributes. */
function datasetOf(props: ReturnType<typeof partnerLinkProps>) {
  return {
    partnerId: props["data-partner-id"],
    category: props["data-category"],
    placement: props["data-placement"],
    position: props["data-position"],
    inStock: props["data-in-stock"],
    affiliate: props["data-affiliate"],
  };
}

function buildFromPage(href: string, pageUrl: string) {
  return buildOutboundLinkClickedProperties({
    href,
    dataset: {},
    pageUrl,
    locales,
  });
}

function parse(query: string) {
  return parseOutboundClick(new URLSearchParams(query));
}

function fetchHeaders(site?: string) {
  return new Headers(site === undefined ? {} : { "Sec-Fetch-Site": site });
}

void test("affiliate shop links are sponsored and ping the click counter", () => {
  const props = partnerLinkProps({
    partnerId: "alts-fast",
    category: "account",
    placement: "get_accounts.card",
    position: 3,
    isAffiliate: true,
    keepReferrer: true,
  });
  assert.equal(props.target, "_blank");
  assert.equal(props.rel, "noopener sponsored");
  assert.equal(
    props.ping,
    "/api/outbound-click?partner_id=alts-fast&placement=get_accounts.card",
  );

  assert.deepEqual(
    buildOutboundLinkClickedProperties({
      href: "https://altsmc.com/?referral=SOULFIRE",
      dataset: datasetOf(props),
      pageUrl: "https://soulfiremc.com/get-accounts",
      locales,
    }),
    {
      partner_id: "alts-fast",
      link_domain: "altsmc.com",
      category: "account",
      placement: "get_accounts.card",
      position: 3,
      in_stock: null,
      is_affiliate: true,
    },
  );
});

void test("a shop's Discord invite keeps the shop as the partner", () => {
  const props = partnerLinkProps({
    partnerId: "mog-alts",
    category: "account",
    placement: "get_accounts.discord",
    inStock: false,
    isAffiliate: false,
  });
  assert.equal(props.rel, "noopener noreferrer nofollow");
  const properties = defined(
    buildOutboundLinkClickedProperties({
      href: "https://discord.gg/mogalts",
      dataset: datasetOf(props),
      pageUrl: "https://soulfiremc.com/de/get-accounts/mog-alts",
      locales,
    }),
  );
  assert.equal(properties.partner_id, "mog-alts");
  assert.equal(properties.category, "account");
  assert.equal(properties.link_domain, "discord.gg");
  assert.equal(properties.position, null);
  assert.equal(properties.in_stock, false);
});

void test("sponsor links stay in the tab, keep the referrer, and are sponsored", () => {
  const props = partnerLinkProps({
    partnerId: "enderdash",
    category: "sponsor",
    placement: "docs.footer_sponsor",
    isAffiliate: false,
    sameTab: true,
    keepReferrer: true,
  });
  assert.equal(props.target, undefined);
  assert.equal(props.rel, "sponsored");
});

void test("links without partner data get a category from the domain or page", () => {
  assert.deepEqual(
    buildFromPage(
      "https://github.com/soulfiremc-com",
      "https://soulfiremc.com/",
    ),
    {
      partner_id: null,
      link_domain: "github.com",
      category: "social",
      placement: "home.link",
      position: null,
      in_stock: null,
      is_affiliate: false,
    },
  );
  const docsLink = defined(
    buildFromPage(
      "https://fabricmc.net/develop",
      "https://soulfiremc.com/pl/docs/start-here",
    ),
  );
  assert.equal(docsLink.category, "docs");
  assert.equal(docsLink.placement, "docs.link");
  const otherLink = defined(
    buildFromPage("https://example.com", "https://soulfiremc.com/get-proxies"),
  );
  assert.equal(otherLink.placement, "get_proxies.link");
});

void test("links that stay on the site or are not web links are not outbound", () => {
  const page = "https://soulfiremc.com/docs";
  assert.equal(buildFromPage("/get-accounts", page), null);
  assert.equal(buildFromPage("https://soulfiremc.com/download", page), null);
  assert.equal(buildFromPage("mailto:support@example.com", page), null);
});

void test("the click counter accepts only listed partners and placements", () => {
  assert.deepEqual(parse("partner_id=localts&placement=get_accounts.card"), {
    partnerId: "localts",
    placement: "get_accounts.card",
  });
  assert.deepEqual(parse("partner_id=iproyal&placement=get_proxies.card"), {
    partnerId: "iproyal",
    placement: "get_proxies.card",
  });
  assert.deepEqual(parse("partner_id=enderdash&placement=home.sponsor"), {
    partnerId: "enderdash",
    placement: "home.sponsor",
  });
  assert.equal(parse("partner_id=unknown&placement=get_accounts.card"), null);
  assert.equal(parse("partner_id=localts&placement=anywhere"), null);
  assert.equal(parse("partner_id=localts"), null);
  assert.equal(parse(""), null);
});

void test("the click counter rejects requests from other sites", () => {
  assert.equal(isSameSiteRequest(fetchHeaders("same-origin")), true);
  assert.equal(isSameSiteRequest(fetchHeaders()), true);
  assert.equal(isSameSiteRequest(fetchHeaders("cross-site")), false);
  assert.equal(isSameSiteRequest(fetchHeaders("same-site")), false);
});

void test("D1 keeps one daily total per partner and placement", async () => {
  const runtime = new Miniflare({
    workers: [
      {
        config: {
          name: "outbound-click-test",
          compatibilityDate: "2026-04-13",
          manifest: {
            mainModule: "worker.js",
            modules: {
              "worker.js": {
                type: "esm",
                contents:
                  "export default { fetch() { return new Response(); } }",
              },
            },
          },
          env: { DB: { type: "d1", id: "outbound-click-db" } },
        },
      },
    ],
  });
  try {
    const binding = await runtime.getD1Database("DB");
    const migrations = await readdir(
      new URL("../drizzle-d1/", import.meta.url),
    );
    for (const name of migrations
      .filter((file) => file.endsWith(".sql"))
      .toSorted()) {
      const sql = await readFile(
        new URL(`../drizzle-d1/${name}`, import.meta.url),
        "utf8",
      );
      const statements = sql
        .split("--> statement-breakpoint")
        .map((statement) => statement.trim())
        .filter(Boolean);
      await binding.batch(
        statements.map((statement) => binding.prepare(statement)),
      );
    }
    const session = binding.withSession("first-primary");

    // The D1 session is request-scoped, so the Effect runs inside it.
    await runWithD1Database({ primary: session, reviews: session }, () =>
      runEffectTest(() =>
        Effect.gen(function* () {
          const card = {
            partnerId: "localts",
            placement: "get_accounts.card",
          } as const;
          yield* recordOutboundClick(card);
          yield* recordOutboundClick(card);
          yield* recordOutboundClick({
            partnerId: "localts",
            placement: "get_accounts.discord",
          });

          const counts = yield* getOutboundClickDailyCounts("1970-01-01");
          const today = defined(counts[0]).day;
          assert.match(today, /^\d{4}-\d{2}-\d{2}$/u);
          assert.deepEqual(counts, [
            {
              partnerId: "localts",
              placement: "get_accounts.card",
              day: today,
              clicks: 2,
            },
            {
              partnerId: "localts",
              placement: "get_accounts.discord",
              day: today,
              clicks: 1,
            },
          ]);
          const futureTotals = yield* getOutboundClickDailyCounts("9999-01-01");
          assert.deepEqual(futureTotals, []);
        }).pipe(Effect.provideService(Database, requestDatabase)),
      ),
    );

    const rows = await binding
      .prepare("SELECT * FROM outbound_click_count ORDER BY placement")
      .all();
    // The table holds only aggregate counts, with no visitor data.
    assert.deepEqual(EffectRecord.keys(defined(rows.results[0])).toSorted(), [
      "count",
      "day",
      "partner_id",
      "placement",
    ]);
  } finally {
    await runtime.dispose();
  }
});

void test("partner IDs name one shop, proxy provider, or sponsor each", async () => {
  const { SHOPS } = await import("@/lib/accounts-data");
  const { PROVIDERS } = await import("@/lib/proxies-data");
  const { SPONSOR_PARTNER_IDS } = await import("@/lib/outbound-links");
  const ids = [
    ...SHOPS.map((shop) => shop.slug),
    ...PROVIDERS.map((provider) => provider.slug),
    ...SPONSOR_PARTNER_IDS,
  ];
  assert.equal(new Set(ids).size, ids.length);
});
