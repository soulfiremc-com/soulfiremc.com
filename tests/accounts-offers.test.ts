import assert from "node:assert/strict";
import test from "node:test";
import {
  compareProviderPrices,
  getShopBySlug,
  type Shop,
} from "@/lib/accounts-data";
import { Effect } from "effect";
import {
  getListingOffer,
  getLiveShopDataEffect,
  getShopAggregateOffer,
  hasLiveStock,
} from "@/lib/accounts-offers";
import { effectTest } from "./effect-test";
import { mockFetchScoped, mockHttpClient } from "./support/http";
import { withEnv } from "./support/env";

// Each test sends its stock requests to its fetch mock.
const options = { layer: mockHttpClient };

effectTest(
  "RaveAlts stock counts cookies as NFA and ignores other products",
  () =>
    Effect.gen(function* () {
      const shop = getShopBySlug("ravealts");
      assert.ok(shop);

      yield* mockFetchScoped((url, init) => {
        assert.equal(url, "https://ravealts.com/api/store/products");
        assert.ok(init.signal instanceof AbortSignal);
        return Promise.resolve(
          Response.json({
            success: true,
            data: [
              {
                name: "Not BanChecked Cookies",
                category: "Cookies",
                stockCount: 87,
              },
              { name: "100m Donut money", category: "DonutSMP", stockCount: 5 },
            ],
          }),
        );
      });

      // MFA stock stays unknown until RaveAlts lists MFA products again.
      const liveData = yield* getLiveShopDataEffect(shop);
      assert.deepEqual(liveData, {
        stockByCategory: { "nfa-accounts": 87 },
      });
    }),
  options,
);

effectTest(
  "AltsMC stock counts full-access products with the configured API key",
  () =>
    Effect.gen(function* () {
      const shop = getShopBySlug("alts-fast");
      assert.ok(shop);
      yield* withEnv("ALTSMC_API_KEY", "amc_live_test");

      yield* mockFetchScoped((url, init) => {
        assert.equal(url, "https://altsmc.com/v1/products");
        assert.equal(
          new Headers(init.headers).get("X-API-Key"),
          "amc_live_test",
        );
        return Promise.resolve(
          Response.json({
            data: {
              products: [
                {
                  product_id: "regular-unbanned",
                  available_quantity: 1369,
                  purchasable: true,
                  traits: { edition: "java", delivery_type: "full_access" },
                },
                {
                  product_id: "hypixel-vip",
                  available_quantity: 0,
                  purchasable: false,
                  traits: { edition: "java", delivery_type: "full_access" },
                },
                // In a cooldown: listed with stock, but not purchasable.
                {
                  product_id: "caped",
                  available_quantity: 40,
                  purchasable: false,
                  traits: { edition: "java", delivery_type: "full_access" },
                },
                {
                  product_id: "bedrock",
                  available_quantity: 30,
                  purchasable: true,
                  traits: { edition: "bedrock", delivery_type: "full_access" },
                },
                {
                  product_id: "token-only",
                  available_quantity: 50,
                  purchasable: true,
                  traits: { edition: "java", delivery_type: "token" },
                },
                // Malformed products are skipped, not fatal.
                { product_id: "broken", available_quantity: "lots" },
              ],
            },
          }),
        );
      });

      const liveData = yield* getLiveShopDataEffect(shop);
      assert.deepEqual(liveData, {
        stockByCategory: { "mfa-accounts": 1369 },
      });
    }),
  options,
);

effectTest(
  "AltsMC stock stays unknown without an API key",
  () =>
    Effect.gen(function* () {
      const shop = getShopBySlug("alts-fast");
      assert.ok(shop);
      yield* withEnv("ALTSMC_API_KEY", undefined);
      const fetchMock = yield* mockFetchScoped(() =>
        Promise.resolve(Response.json({})),
      );

      const liveData = yield* getLiveShopDataEffect(shop);
      assert.deepEqual(liveData, {});
      assert.equal(fetchMock.mock.callCount(), 0);
    }),
  options,
);

effectTest(
  "Nicealts stock groups product IDs into NFA and MFA",
  () =>
    Effect.gen(function* () {
      const shop = getShopBySlug("nicealts");
      assert.ok(shop);

      yield* mockFetchScoped((url) => {
        assert.equal(url, "https://app.nicealts.com/public/stock");
        return Promise.resolve(
          Response.json({
            status: "success",
            // 7 and 8 are MFA. 668 is not listed in the Nicealts shop.
            stock: {
              "1": 3,
              "4": 4,
              "6": 2,
              "10": 1,
              "7": 50,
              "8": 9,
              "668": 44,
            },
            prices: { "1": 10 },
          }),
        );
      });

      const result = yield* getLiveShopDataEffect(shop);
      assert.deepEqual(result.stockByCategory, {
        "nfa-accounts": 10,
        "mfa-accounts": 59,
      });
    }),
  options,
);

effectTest(
  "ZZXGP stock counts NFA products",
  () =>
    Effect.gen(function* () {
      const shop = getShopBySlug("zzxgp");
      assert.ok(shop);

      yield* mockFetchScoped((url) => {
        assert.equal(url, "https://zzxgp.me/api/public/stock");
        return Promise.resolve(
          Response.json([
            { id: 1, name: "mctoken NFA", price: 8, stock: 12 },
            { id: 2, name: "Hypixel MFA", price: 500, stock: 4 },
          ]),
        );
      });

      const result = yield* getLiveShopDataEffect(shop);
      assert.deepEqual(result.stockByCategory, { "nfa-accounts": 12 });
    }),
  options,
);

effectTest(
  "shops without a stock feed skip the request and show no stock",
  () =>
    Effect.gen(function* () {
      const shop = getShopBySlug("fernan");
      assert.ok(shop);
      const fetchMock = yield* mockFetchScoped(() =>
        Promise.resolve(Response.json({ nfa: 5 })),
      );

      assert.equal(hasLiveStock(shop), false);
      const liveData = yield* getLiveShopDataEffect(shop);
      assert.deepEqual(liveData, {});
      assert.equal(fetchMock.mock.callCount(), 0);
      assert.equal(hasLiveStock({ slug: "localts" }), true);
    }),
  options,
);

await test("marketplace offers do not invent a numeric price", () => {
  const shop = getShopBySlug("gameboost");
  assert.ok(shop);

  const offer = getListingOffer(shop, "mfa-accounts", undefined);
  assert.equal(offer.price, undefined);
  assert.equal(offer.priceCurrency, undefined);
  assert.equal(offer.url, "https://soulfiremc.com/get-accounts/gameboost");
  assert.equal(getShopAggregateOffer(shop), undefined);
});

await test("free and priced accounts retain their USD offers", () => {
  const shop = getShopBySlug("fastalts");
  assert.ok(shop);

  const freeOffer = getListingOffer(shop, "mfa-accounts", 0);
  assert.equal(freeOffer.price, "0.00");
  assert.equal(freeOffer.priceCurrency, "USD");

  const pricedOffer = getListingOffer(shop, "mfa-accounts", 18.99);
  assert.equal(pricedOffer.price, "18.99");
  assert.equal(pricedOffer.priceCurrency, "USD");
});

await test("aggregate prices exclude categories without a numeric price", () => {
  const shop: Shop = {
    slug: "mixed-pricing",
    name: "Mixed pricing",
    url: "https://example.com/accounts",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.localts.nfa.summary",
        badges: [],
        price: "common.free",
        priceValue: 0,
      },
      "mfa-accounts": {
        summary: "providers.accounts.localts.mfa.summary",
        badges: [],
        price: "common.variesBySeller",
      },
    },
  };

  const aggregate = getShopAggregateOffer(shop, {
    stockByCategory: { "nfa-accounts": 0, "mfa-accounts": 8 },
  });
  assert.ok(aggregate);
  assert.equal(aggregate.lowPrice, "0.00");
  assert.equal(aggregate.highPrice, "0.00");
  assert.equal(aggregate.offerCount, 1);
  assert.equal(aggregate.availability, "https://schema.org/OutOfStock");
});

await test("price sorting keeps unknown prices last in both directions", () => {
  const providers = [
    { slug: "variable", priceValue: undefined },
    { slug: "paid", priceValue: 18.99 },
    { slug: "free", priceValue: 0 },
    { slug: "budget", priceValue: 6.99 },
    { slug: "another-variable", priceValue: undefined },
  ];

  assert.deepEqual(
    providers
      .slice()
      .toSorted((a, b) => compareProviderPrices(a, b, "price-asc"))
      .map((provider) => provider.slug),
    ["free", "budget", "paid", "variable", "another-variable"],
  );
  assert.deepEqual(
    providers
      .slice()
      .toSorted((a, b) => compareProviderPrices(a, b, "price-desc"))
      .map((provider) => provider.slug),
    ["paid", "budget", "free", "variable", "another-variable"],
  );
});

effectTest(
  "Localts stock groups products by account category",
  () =>
    Effect.gen(function* () {
      const shop = getShopBySlug("localts");
      assert.ok(shop);
      yield* withEnv("LOCALTS_API_KEY", "lc.test-key");

      yield* mockFetchScoped((url, init) => {
        assert.equal(url, "https://localts.store/v1/products");
        assert.equal(new Headers(init.headers).get("X-API-Key"), "lc.test-key");
        return Promise.resolve(
          Response.json({
            success: true,
            products: [
              // "Non-Full Access" must not count as full access.
              {
                category: "Minecraft (Non-Full Access)",
                name: "Hypixel Unbanned",
                stock: 3534,
              },
              {
                category: "Minecraft (Non-Full Access)",
                name: "Hypixel Level 21+",
                stock: 174,
              },
              {
                category: "Minecraft (Full Access)",
                name: "Full Access Account (No rank)",
                stock: 827,
              },
              // Malformed products are skipped, not fatal.
              {
                category: "Minecraft (Full Access)",
                name: "Broken",
                stock: null,
              },
              // Not accounts, even though the description mentions Hypixel.
              {
                category: "VPN",
                name: "IPVanish VPN",
                description: "Perfect for hypixel",
                stock: 40,
              },
            ],
          }),
        );
      });

      const liveData = yield* getLiveShopDataEffect(shop);
      assert.deepEqual(liveData, {
        stockByCategory: { "nfa-accounts": 3708, "mfa-accounts": 827 },
      });
    }),
  options,
);

effectTest(
  "Localts stock stays unknown without an API key",
  () =>
    Effect.gen(function* () {
      const shop = getShopBySlug("localts");
      assert.ok(shop);
      yield* withEnv("LOCALTS_API_KEY", undefined);
      const fetchMock = yield* mockFetchScoped(() =>
        Promise.resolve(Response.json({})),
      );

      const liveData = yield* getLiveShopDataEffect(shop);
      assert.deepEqual(liveData, {});
      assert.equal(fetchMock.mock.callCount(), 0);
    }),
  options,
);

effectTest(
  "missing or failed stock lookups do not claim availability",
  () =>
    Effect.gen(function* () {
      const shop = getShopBySlug("localts");
      assert.ok(shop);
      assert.equal(
        getListingOffer(shop, "nfa-accounts", 0.12).availability,
        undefined,
      );
      assert.equal(getShopAggregateOffer(shop)?.availability, undefined);
      yield* withEnv("LOCALTS_API_KEY", "lc.test-key");
      const fetchMock = yield* mockFetchScoped(() =>
        Promise.resolve(new Response("Unavailable", { status: 503 })),
      );
      const liveData = yield* getLiveShopDataEffect(shop);
      assert.equal(fetchMock.mock.callCount(), 1);
      assert.equal(
        getListingOffer(shop, "nfa-accounts", 0.12, liveData).availability,
        undefined,
      );
    }),
  options,
);

await test("aggregate stock remains unknown when only an empty category is known", () => {
  const shop = getShopBySlug("localts");
  assert.ok(shop);
  const partial = { stockByCategory: { "nfa-accounts": 0 } };
  assert.equal(
    getListingOffer(shop, "nfa-accounts", 0.12, partial).availability,
    "https://schema.org/OutOfStock",
  );
  assert.equal(
    getListingOffer(shop, "mfa-accounts", 5, partial).availability,
    undefined,
  );
  assert.equal(getShopAggregateOffer(shop, partial)?.availability, undefined);
  assert.equal(getShopAggregateOffer(shop, partial)?.inventoryLevel, undefined);
  assert.equal(
    getShopAggregateOffer(shop, {
      stockByCategory: { "nfa-accounts": 0, "mfa-accounts": 2 },
    })?.availability,
    "https://schema.org/InStock",
  );
  assert.equal(
    getShopAggregateOffer(shop, {
      stockByCategory: { "nfa-accounts": 0, "mfa-accounts": 0 },
    })?.availability,
    "https://schema.org/OutOfStock",
  );
});
