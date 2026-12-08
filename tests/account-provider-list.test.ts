import assert from "node:assert/strict";
import test from "node:test";
import { defined } from "./support/defined";
import {
  countAccountFilterOptions,
  filterAccountProviders,
  sortAccountProviders,
} from "@/lib/account-provider-list";
import { PROVIDERS, type Provider } from "@/lib/accounts-data";
import { emptyReviewSummary } from "@/lib/review-core";

const now = Date.parse("2026-11-06T12:00:00Z");
const promoted = defined(
  PROVIDERS.find(
    (provider) =>
      provider.slug === "localts" && provider.category === "nfa-accounts",
  ),
);
const { promotedUntil: _promotedUntil, ...unpromoted } = promoted;
const free: Provider = {
  ...unpromoted,
  slug: "free",
  name: "Free",
  priceValue: 0,
  badges: ["free"],
};
const paid: Provider = {
  ...free,
  slug: "paid",
  name: "Paid",
  priceValue: 1,
  badges: ["instant-delivery"],
};

await test("free and feature filters exclude promoted providers that do not match", () => {
  assert.deepEqual(
    filterAccountProviders([promoted, free, paid], undefined, ["free"]),
    [free],
  );
  assert.deepEqual(
    filterAccountProviders([promoted, free, paid], "mfa-accounts", ["free"]),
    [],
  );
  assert.deepEqual(
    filterAccountProviders([promoted, free, paid], undefined, [
      "free",
      "instant-delivery",
    ]),
    [],
  );
});

await test("explicit price sorting includes promoted listings and preserves the input", () => {
  const providers = [paid, promoted, free];
  assert.deepEqual(
    sortAccountProviders(providers, "price-asc", {}, now).map(
      (provider) => provider.slug,
    ),
    ["free", "localts", "paid"],
  );
  assert.deepEqual(
    sortAccountProviders(providers, "price-desc", {}, now).map(
      (provider) => provider.slug,
    ),
    ["paid", "localts", "free"],
  );
  assert.deepEqual(providers, [paid, promoted, free]);
});

await test("price sorting keeps per-credit and subscription listings after account prices", () => {
  const nfa = PROVIDERS.filter(
    (provider) => provider.category === "nfa-accounts",
  );
  for (const sort of ["price-asc", "price-desc"] as const) {
    const slugs = sortAccountProviders(nfa, sort, {}, now).map(
      (provider) => provider.slug,
    );
    const firstUnpriced = slugs.findIndex((slug) =>
      ["atomic-nfas", "mog-alts", "skycron"].includes(slug),
    );
    assert.deepEqual(slugs.slice(firstUnpriced).toSorted(), [
      "atomic-nfas",
      "mog-alts",
      "skycron",
    ]);
  }
});

await test("promotion affects default ordering but not an explicit rating sort", () => {
  const summaries = {
    localts: { ...emptyReviewSummary(), averageRating: 2, reviewCount: 100 },
    free: { ...emptyReviewSummary(), averageRating: 5, reviewCount: 20 },
  };
  assert.equal(
    defined(
      sortAccountProviders([free, promoted], "default", summaries, now)[0],
    ).slug,
    "localts",
  );
  assert.equal(
    defined(
      sortAccountProviders([promoted, free], "best-rated", summaries, now)[0],
    ).slug,
    "free",
  );
});

await test("featured order keeps the curated order and ignores reviews", () => {
  const summaries = {
    paid: { ...emptyReviewSummary(), averageRating: 5, reviewCount: 500 },
  };
  assert.deepEqual(
    sortAccountProviders([free, paid, promoted], "default", summaries, now).map(
      (provider) => provider.slug,
    ),
    ["localts", "free", "paid"],
  );
});

await test("filter option counts show the results each option would give", () => {
  const mfa: Provider = {
    ...paid,
    slug: "mfa",
    category: "mfa-accounts",
    badges: ["instant-delivery", "bulk-discount"],
  };
  const providers = [promoted, free, paid, mfa];
  const categories = ["mfa-accounts", "nfa-accounts"] as const;
  const badges = ["free", "instant-delivery", "bulk-discount"] as const;

  assert.deepEqual(
    countAccountFilterOptions(providers, categories, badges, undefined, []),
    {
      categories: { "mfa-accounts": 1, "nfa-accounts": 3 },
      badges: { free: 1, "instant-delivery": 3, "bulk-discount": 1 },
    },
  );
  // Categories keep the selected features. Features combine with them.
  assert.deepEqual(
    countAccountFilterOptions(providers, categories, badges, "nfa-accounts", [
      "instant-delivery",
    ]),
    {
      categories: { "mfa-accounts": 1, "nfa-accounts": 2 },
      badges: { free: 0, "instant-delivery": 2, "bulk-discount": 0 },
    },
  );
});
