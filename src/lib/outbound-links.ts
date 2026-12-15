import { Result } from "effect";
import type {
  OutboundLinkCategory,
  OutboundLinkClickedProperties,
} from "./analytics-events";

/** The first-party endpoint that counts partner link clicks. */
export const OUTBOUND_CLICK_PATH = "/api/outbound-click";

/** Sponsors that are not shops or proxy providers. */
export const SPONSOR_PARTNER_IDS = ["enderdash"] as const;

/** Where a partner link sits. The click counter accepts only these values. */
export const PARTNER_LINK_PLACEMENTS = [
  "get_accounts.card",
  "get_accounts.card_discount",
  "get_accounts.page_primary",
  "get_accounts.page_website",
  "get_accounts.discord",
  "get_accounts.trustpilot",
  "get_accounts.social",
  "get_accounts.listing_price",
  "get_accounts.listing_buy",
  "get_accounts.listing_discount",
  "get_proxies.card",
  "get_proxies.page_primary",
  "get_proxies.social",
  "home.sponsor",
  "docs.footer_sponsor",
] as const;

export type PartnerLinkPlacement = (typeof PARTNER_LINK_PLACEMENTS)[number];

export function isPartnerLinkPlacement(
  value: string,
): value is PartnerLinkPlacement {
  return PARTNER_LINK_PLACEMENTS.some((placement) => placement === value);
}

export type PartnerLink = {
  partnerId: string;
  category: Extract<OutboundLinkCategory, "account" | "proxy" | "sponsor">;
  placement: PartnerLinkPlacement;
  /** The 1-based index in a list. Leave it out outside a list. */
  position?: number | undefined;
  /** Leave it out when the shop publishes no stock. */
  inStock?: boolean | undefined;
  isAffiliate: boolean;
  /** Send the `Referer` header, for partners that attribute visits by it. */
  keepReferrer?: boolean;
  /** Open the link in the current tab instead of a new one. */
  sameTab?: boolean;
};

/** The ping URL that counts one click on a partner link. */
export function getOutboundClickUrl(
  link: Pick<PartnerLink, "partnerId" | "placement">,
): string {
  const params = new URLSearchParams({
    partner_id: link.partnerId,
    placement: link.placement,
  });
  return `${OUTBOUND_CLICK_PATH}?${params.toString()}`;
}

/** The `rel` tokens for a partner link. */
export function getPartnerLinkRel(
  link: Pick<
    PartnerLink,
    "category" | "isAffiliate" | "keepReferrer" | "sameTab"
  >,
): string {
  // Google asks for `sponsored` on paid and affiliate links and `nofollow` on
  // other links that the site does not vouch for.
  const paid = link.isAffiliate || link.category === "sponsor";
  return [
    link.sameTab === true ? "" : "noopener",
    link.keepReferrer === true ? "" : "noreferrer",
    paid ? "sponsored" : "nofollow",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Attributes for a partner link. The `href` stays the real destination, so
 * search engines see no redirect. The `ping` attribute counts the click, and
 * the data attributes describe it to the site-wide click listener.
 */
export function partnerLinkProps(link: PartnerLink) {
  return {
    target: link.sameTab === true ? undefined : "_blank",
    rel: getPartnerLinkRel(link),
    ping: getOutboundClickUrl(link),
    "data-partner-id": link.partnerId,
    "data-category": link.category,
    "data-placement": link.placement,
    "data-position":
      link.position === undefined ? undefined : String(link.position),
    "data-in-stock":
      link.inStock === undefined ? undefined : String(link.inStock),
    "data-affiliate": String(link.isAffiliate),
  };
}

const SOCIAL_HOSTS = [
  "discord.gg",
  "discord.com",
  "github.com",
  "youtube.com",
  "x.com",
  "twitter.com",
  "reddit.com",
  "tiktok.com",
  "instagram.com",
  "t.me",
];

function isSocialHost(hostname: string): boolean {
  return SOCIAL_HOSTS.some(
    (host) => hostname === host || hostname.endsWith(`.${host}`),
  );
}

/** The site section of a page path, without the optional locale prefix. */
function getPageSection(pathname: string, locales: readonly string[]) {
  const segments = pathname.split("/").filter(Boolean);
  const first = segments[0];
  const section =
    first !== undefined && locales.includes(first) ? segments[1] : first;
  return section?.replaceAll("-", "_") ?? "home";
}

const CATEGORIES = new Set<string>([
  "proxy",
  "account",
  "sponsor",
  "social",
  "docs",
  "other",
] satisfies OutboundLinkCategory[]);

function isCategory(value: string | undefined): value is OutboundLinkCategory {
  return value !== undefined && CATEGORIES.has(value);
}

function parsePosition(value: string | undefined): number | null {
  const position = Number(value);
  return Number.isInteger(position) && position > 0 ? position : null;
}

function parseBoolean(value: string | undefined): boolean | null {
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

/**
 * Describes a click on a link that leaves the site. Partner links carry their
 * details in data attributes. Other links get a category from their domain or
 * the page. Returns null for links that stay on the site or are not web links.
 */
export function buildOutboundLinkClickedProperties({
  href,
  dataset,
  pageUrl,
  locales,
}: {
  href: string;
  dataset: Readonly<Record<string, string | undefined>>;
  pageUrl: string;
  locales: readonly string[];
}): OutboundLinkClickedProperties | null {
  const urls = Result.try(() => {
    const page = new URL(pageUrl);
    return { page, url: new URL(href, page) };
  });
  if (Result.isFailure(urls)) return null;
  const { url, page } = urls.success;
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.origin === page.origin) return null;

  const section = getPageSection(page.pathname, locales);
  const partnerId = dataset["partnerId"] ?? null;
  const declaredCategory = dataset["category"];
  const category: OutboundLinkCategory = isCategory(declaredCategory)
    ? declaredCategory
    : isSocialHost(url.hostname)
      ? "social"
      : section === "docs"
        ? "docs"
        : "other";

  return {
    partner_id: partnerId,
    link_domain: url.hostname,
    category,
    placement: dataset["placement"] ?? `${section}.link`,
    position: parsePosition(dataset["position"]),
    in_stock: parseBoolean(dataset["inStock"]),
    is_affiliate: dataset["affiliate"] === "true",
  };
}
