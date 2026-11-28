import { getShopBySlug } from "@/lib/accounts-data";
import { getProviderBySlug } from "@/lib/proxies-data";
import type { ItemType } from "@/lib/review-core";

/** The short link a shop sends its customers to collect reviews. */
export function getReviewLinkUrl(slug: string) {
  return `https://soulfiremc.com/review/${slug}`;
}

export type ReviewTarget = {
  itemType: ItemType;
  slug: string;
  name: string;
  logo?: string;
};

/**
 * Find the listing a review link points to. Account shops and proxy
 * providers share one link namespace, so their slugs must stay unique.
 */
export function getReviewTarget(slug: string): ReviewTarget | undefined {
  const shop = getShopBySlug(slug);
  if (shop) {
    return { itemType: "account", slug, name: shop.name, logo: shop.logo };
  }
  const provider = getProviderBySlug(slug);
  if (provider) {
    return {
      itemType: "proxy",
      slug,
      name: provider.name,
      logo: provider.logo,
    };
  }
  return undefined;
}
