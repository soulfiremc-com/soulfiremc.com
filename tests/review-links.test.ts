import assert from "node:assert/strict";
import test from "node:test";
import { SHOPS } from "@/lib/accounts-data";
import { PROVIDERS } from "@/lib/proxies-data";
import { getReviewLinkUrl, getReviewTarget } from "@/lib/review-links";

void test("review links resolve account shops and proxy providers", () => {
  const shop = SHOPS[0];
  const provider = PROVIDERS.find((entry) => entry.slug !== shop?.slug);
  assert.ok(shop);
  assert.ok(provider);
  assert.deepEqual(getReviewTarget(shop.slug), {
    itemType: "account",
    slug: shop.slug,
    name: shop.name,
    logo: shop.logo,
  });
  assert.deepEqual(getReviewTarget(provider.slug), {
    itemType: "proxy",
    slug: provider.slug,
    name: provider.name,
    logo: provider.logo,
  });
  assert.equal(getReviewTarget("no-such-shop"), undefined);
  assert.equal(
    getReviewLinkUrl(shop.slug, "en"),
    `https://soulfiremc.com/review/${shop.slug}`,
  );
  // Customers read the page in the language the owner copied the link from.
  assert.equal(
    getReviewLinkUrl(shop.slug, "de"),
    `https://soulfiremc.com/de/review/${shop.slug}`,
  );
});

void test("account shops and proxy providers keep distinct review link slugs", () => {
  const shopSlugs = new Set(SHOPS.map((shop) => shop.slug));
  assert.deepEqual(
    PROVIDERS.filter((provider) => shopSlugs.has(provider.slug)).map(
      (provider) => provider.slug,
    ),
    [],
  );
});
