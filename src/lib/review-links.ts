import { getShopBySlug } from "@/lib/accounts-data";
import { type Locale, localizePath } from "@/lib/i18n";
import { getProviderBySlug } from "@/lib/proxies-data";
import type { ItemType } from "@/lib/review-core";

/**
 * The short link a shop sends its customers to collect reviews. It opens in
 * the language the shop owner copied it from.
 */
export function getReviewLinkUrl(slug: string, locale: Locale) {
  return `https://soulfiremc.com${localizePath(`/review/${slug}`, locale)}`;
}

export type ReviewTarget = {
  itemType: ItemType;
  slug: string;
  name: string;
  logo?: string | undefined;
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
