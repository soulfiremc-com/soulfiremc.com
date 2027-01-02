import type { MessageKey } from "@/lib/messages";
import {
  ArrowDownNarrowWide,
  ArrowUpNarrowWide,
  Gift,
  Handshake,
  Heart,
  Package,
  Plug,
  Shield,
  Star,
  Zap,
} from "lucide-react";

import type { SocialLink } from "@/components/social-link-buttons";

export type { SocialLink };

export type FilterableBadge =
  | "free"
  | "high-quality"
  | "instant-delivery"
  | "replacement-warranty"
  | "lifetime-warranty"
  | "bulk-discount";

export type Badge =
  | FilterableBadge
  | "12h-warranty"
  | "official-integration"
  | "partner"
  | "affiliate";

export type ProviderThemeName =
  | "localts"
  | "fernan"
  | "altsmc"
  | "shibamc"
  | "g2g";

export type ProviderTheme = {
  ring: string;
  bg: string;
  cardShadow: string;
  badge: string;
  logo: string;
  price: string;
  primaryButton: string;
  secondaryButton: string;
};

export type Category = "nfa-accounts" | "mfa-accounts";

export type SortOption = "default" | "best-rated" | "price-asc" | "price-desc";

export type Listing = {
  summary: MessageKey;
  badges: Badge[];
  price: string;
  // Lowest USD price for one account. Leave it out for per-credit,
  // subscription, and marketplace prices, which do not compare.
  priceValue?: number;
  couponCode?: string;
  couponDiscount?: MessageKey;
  linkDiscountMessage?: MessageKey;
  priceDetails?: MessageKey;
};

export type Shop = {
  slug: string;
  name: string;
  logo?: string;
  theme?: ProviderThemeName;
  url: string;
  websiteUrl?: string;
  discordUrl?: string;
  trustpilotUrl?: string;
  socialLinks?: SocialLink[];
  paymentMethods?: string[];
  startDate?: string;
  promotedUntil?: string;
  listings: Partial<Record<Category, Listing>>;
};

export type Provider = {
  slug: string;
  name: string;
  logo?: string;
  theme?: ProviderThemeName;
  summary: MessageKey;
  url: string;
  websiteUrl?: string;
  discordUrl?: string;
  trustpilotUrl?: string;
  socialLinks?: SocialLink[];
  paymentMethods?: string[];
  startDate?: string;
  promotedUntil?: string;
  badges: Badge[];
  category: Category;
  price: string;
  priceValue?: number | undefined;
  couponCode?: string;
  couponDiscount?: MessageKey;
  linkDiscountMessage?: MessageKey;
  priceDetails?: MessageKey;
};

export function isProviderPromoted(
  provider: Pick<Provider, "promotedUntil">,
  now: number,
): boolean {
  return (
    provider.promotedUntil !== undefined &&
    now < Date.parse(provider.promotedUntil)
  );
}

export function compareProviderPrices(
  a: Pick<Provider, "priceValue">,
  b: Pick<Provider, "priceValue">,
  sort: "price-asc" | "price-desc",
): number {
  if (a.priceValue === undefined) {
    return b.priceValue === undefined ? 0 : 1;
  }
  if (b.priceValue === undefined) {
    return -1;
  }
  return sort === "price-asc"
    ? a.priceValue - b.priceValue
    : b.priceValue - a.priceValue;
}

export function getDiscordInviteUrl(
  provider: Pick<Provider, "discordUrl" | "url">,
): string | null {
  const discordLink = provider.discordUrl ?? provider.url;
  return /(discord\.gg|discord\.com\/invite)/iu.test(discordLink) ||
    provider.discordUrl
    ? discordLink
    : null;
}

export const PROVIDER_THEMES: Record<ProviderThemeName, ProviderTheme> = {
  localts: {
    ring: "ring-localts-blue/25 dark:ring-localts-sky/20",
    bg: "border-localts-blue/25 bg-localts-sky/10 dark:border-localts-sky/20 dark:bg-localts-navy/35",
    cardShadow: "shadow-sm shadow-localts-navy/10 dark:shadow-none",
    badge:
      "border border-localts-blue/25 bg-localts-blue/10 text-localts-navy dark:border-localts-sky/25 dark:bg-localts-sky/10 dark:text-localts-sky",
    logo: "ring-2 ring-localts-blue/30 bg-white dark:ring-localts-sky/30",
    price:
      "border border-localts-blue/25 bg-white text-localts-navy dark:border-localts-sky/25 dark:bg-localts-blue/20 dark:text-localts-sky",
    primaryButton:
      "bg-localts-navy text-white hover:bg-localts-blue dark:bg-localts-sky dark:text-localts-navy dark:hover:bg-localts-sky/85",
    secondaryButton:
      "border border-localts-blue/25 bg-white/80 text-localts-navy hover:bg-localts-sky/20 dark:border-localts-sky/20 dark:bg-localts-navy/60 dark:text-localts-sky dark:hover:bg-localts-blue/25",
  },
  fernan: {
    ring: "ring-amber-400/45 dark:ring-amber-300/30",
    bg: "border-amber-400/30 bg-amber-50/65 dark:border-amber-300/20 dark:bg-amber-950/20",
    cardShadow: "shadow-[0_12px_30px_-22px_rgba(217,119,6,0.65)]",
    badge:
      "border border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-300",
    logo: "ring-2 ring-amber-400/40 bg-amber-100 shadow-sm dark:bg-amber-100/90",
    price:
      "border border-amber-500/30 bg-amber-100/80 text-amber-900 dark:bg-amber-300/15 dark:text-amber-200",
    primaryButton: "bg-red-600 text-white hover:bg-red-700",
    secondaryButton:
      "border border-amber-500/25 bg-amber-100/70 text-amber-950 hover:bg-amber-200/70 dark:bg-amber-300/10 dark:text-amber-100 dark:hover:bg-amber-300/15",
  },
  altsmc: {
    ring: "ring-green-500/35 dark:ring-green-400/25",
    bg: "border-green-500/25 bg-green-50/55 dark:border-green-400/20 dark:bg-green-950/20",
    cardShadow: "shadow-[0_12px_30px_-22px_rgba(92,176,48,0.65)]",
    badge:
      "border border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    logo: "ring-2 ring-green-500/40 bg-green-950 shadow-sm",
    price:
      "border border-amber-500/30 bg-amber-100/80 text-amber-900 dark:bg-amber-300/15 dark:text-amber-200",
    primaryButton:
      "bg-green-700 text-white hover:bg-green-800 dark:bg-green-400 dark:text-green-950 dark:hover:bg-green-300",
    secondaryButton:
      "border border-green-500/25 bg-green-100/70 text-green-950 hover:bg-green-200/70 dark:bg-green-300/10 dark:text-green-100 dark:hover:bg-green-300/15",
  },
  shibamc: {
    ring: "ring-shibamc-blue/50 dark:ring-shibamc-blue/40",
    bg: "border-shibamc-blue/40 bg-shibamc-blue/5 dark:border-shibamc-blue/25 dark:bg-shibamc-ink/60",
    cardShadow: "shadow-[0_12px_30px_-22px_rgba(30,59,255,0.7)]",
    badge:
      "border border-shibamc-blue/25 bg-shibamc-blue/10 text-shibamc-blue dark:border-shibamc-blue/30 dark:bg-shibamc-blue/15 dark:text-white",
    logo: "ring-2 ring-shibamc-blue/50 bg-shibamc-ink shadow-sm",
    price:
      "border border-shibamc-blue/25 bg-shibamc-blue/10 text-shibamc-ink dark:border-shibamc-blue/30 dark:bg-shibamc-blue/15 dark:text-white",
    primaryButton:
      "bg-shibamc-blue text-white hover:bg-shibamc-blue/85 dark:bg-shibamc-blue dark:text-white dark:hover:bg-shibamc-blue/85",
    secondaryButton:
      "border border-shibamc-blue/25 bg-shibamc-blue/10 text-shibamc-ink hover:bg-shibamc-blue/20 dark:border-shibamc-blue/25 dark:bg-shibamc-ink/80 dark:text-white dark:hover:bg-shibamc-blue/20",
  },
  g2g: {
    ring: "ring-g2g-red/40 dark:ring-g2g-red/35",
    bg: "border-g2g-red/25 bg-g2g-red/5 dark:border-g2g-red/25 dark:bg-g2g-ink/70",
    cardShadow: "shadow-[0_12px_30px_-22px_rgba(229,28,40,0.7)]",
    badge:
      "border border-g2g-red/25 bg-g2g-red/10 text-g2g-red dark:border-g2g-red/30 dark:bg-g2g-red/15 dark:text-foreground",
    logo: "ring-2 ring-g2g-red/40 bg-white shadow-sm",
    price:
      "border border-g2g-red/25 bg-white text-g2g-ink dark:border-g2g-red/30 dark:bg-g2g-red/15 dark:text-foreground",
    primaryButton: "bg-g2g-red text-white hover:bg-g2g-red/85",
    secondaryButton:
      "border border-g2g-ink/15 bg-white/80 text-g2g-ink hover:bg-g2g-red/10 dark:border-g2g-red/25 dark:bg-g2g-ink/80 dark:text-foreground dark:hover:bg-g2g-red/15",
  },
};

export const BADGE_CONFIG: Record<
  Badge,
  {
    label: MessageKey;
    className: string;
    description: MessageKey;
    icon: React.ReactNode;
  }
> = {
  free: {
    label: "common.free",
    className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    description: "providers.accounts.badges.free.description",
    icon: <Gift className="size-3" />,
  },
  "high-quality": {
    label: "providers.badges.high-quality.label",
    className: "bg-blue-500/10 text-blue-700 dark:text-blue-400",
    description: "providers.accounts.badges.high-quality.description",
    icon: <Star className="size-3" />,
  },
  "instant-delivery": {
    label: "providers.badges.instant-delivery.label",
    className: "bg-purple-500/10 text-purple-700 dark:text-purple-400",
    description: "providers.accounts.badges.instant-delivery.description",
    icon: <Zap className="size-3" />,
  },
  "replacement-warranty": {
    label: "providers.badges.replacement-warranty.label",
    className: "bg-success/10 text-green-800 dark:text-success",
    description: "providers.accounts.badges.replacement-warranty.description",
    icon: <Shield className="size-3" />,
  },
  "lifetime-warranty": {
    label: "providers.badges.lifetime-warranty.label",
    className: "bg-success/10 text-green-800 dark:text-success",
    description: "providers.accounts.badges.lifetime-warranty.description",
    icon: <Shield className="size-3" />,
  },
  "12h-warranty": {
    label: "providers.badges.12h-warranty.label",
    className: "bg-yellow-500/10 text-warning dark:text-yellow-400",
    description: "providers.accounts.badges.12h-warranty.description",
    icon: <Shield className="size-3" />,
  },
  "bulk-discount": {
    label: "providers.badges.bulk-discount.label",
    className: "bg-orange-500/10 text-orange-700 dark:text-orange-400",
    description: "providers.accounts.badges.bulk-discount.description",
    icon: <Package className="size-3" />,
  },
  "official-integration": {
    label: "providers.badges.official-integration.label",
    className: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-400",
    description: "providers.accounts.badges.official-integration.description",
    icon: <Plug className="size-3" />,
  },
  partner: {
    label: "providers.badges.partner.label",
    className: "bg-amber-500/10 text-amber-800 dark:text-amber-400",
    description: "providers.accounts.badges.partner.description",
    icon: <Heart className="size-3 fill-current" />,
  },
  affiliate: {
    label: "providers.badges.affiliate.label",
    className: "bg-rose-500/10 text-rose-700 dark:text-rose-400",
    description: "providers.accounts.badges.affiliate.description",
    icon: <Handshake className="size-3" />,
  },
};

export const CATEGORY_CONFIG: Record<
  Category,
  { label: MessageKey; description: MessageKey }
> = {
  "nfa-accounts": {
    label: "providers.accounts.categories.nfa-accounts.label",
    description: "providers.accounts.categories.nfa-accounts.description",
  },
  "mfa-accounts": {
    label: "providers.accounts.categories.mfa-accounts.label",
    description: "providers.accounts.categories.mfa-accounts.description",
  },
};

export const SORT_CONFIG: Record<
  SortOption,
  { label: MessageKey; icon?: React.ReactNode }
> = {
  default: {
    label: "providers.sort.default",
    icon: <Star className="size-3" />,
  },
  "best-rated": {
    label: "providers.sort.best-rated",
    icon: <Star className="size-3 fill-current" />,
  },
  "price-asc": {
    label: "providers.sort.price-asc",
    icon: <ArrowUpNarrowWide className="size-3" />,
  },
  "price-desc": {
    label: "providers.sort.price-desc",
    icon: <ArrowDownNarrowWide className="size-3" />,
  },
};

export const FILTER_BADGES: readonly FilterableBadge[] = [
  "free",
  "high-quality",
  "instant-delivery",
  "replacement-warranty",
  "lifetime-warranty",
  "bulk-discount",
];

export const FILTER_CATEGORIES: readonly Category[] = [
  "mfa-accounts",
  "nfa-accounts",
];

// Shop order is arranged to preserve the recommended sort order
// within both NFA and MFA category sections when derived into PROVIDERS.
export const SHOPS: Shop[] = [
  {
    slug: "ravealts",
    name: "Ravealts",
    logo: "/accounts/ravealts.gif",
    url: "https://ravealts.com?via=soulfire",
    websiteUrl: "https://ravealts.com?via=soulfire",
    discordUrl: "https://discord.ravealts.com",
    trustpilotUrl: "https://www.trustpilot.com/review/ravealts.com",
    paymentMethods: [
      "Crypto",
      "Link",
      "Card",
      "Apple Pay",
      "Google Pay",
      "Klarna",
      "EPS",
      "Bancontact",
      "Amazon Pay",
      "Cash App",
      "Bank Transfer",
    ],
    socialLinks: [
      { platform: "youtube", url: "https://www.youtube.com/@ravealts" },
      { platform: "tiktok", url: "https://www.tiktok.com/@ravealts" },
      { platform: "telegram", url: "https://t.me/ravealtsofficial" },
      { platform: "x", url: "https://x.com/ravealts" },
    ],
    startDate: "Jul 2025",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.ravealts.nfa.summary",
        badges: [
          "affiliate",
          "official-integration",
          "high-quality",
          "instant-delivery",
          "bulk-discount",
        ],
        price: "6¢",
        priceValue: 0.06,
        couponCode: "SOULFIRE",
        couponDiscount: "offers.tenPercentOff",
        priceDetails: "providers.accounts.ravealts.nfa.priceDetails",
      },
      "mfa-accounts": {
        summary: "providers.accounts.ravealts.mfa.summary",
        badges: [
          "affiliate",
          "official-integration",
          "high-quality",
          "lifetime-warranty",
        ],
        price: "$6.00+",
        priceValue: 6,
        couponCode: "SOULFIRE",
        couponDiscount: "offers.tenPercentOff",
      },
    },
  },
  {
    slug: "fernan",
    name: "Fernan's Club",
    logo: "/accounts/fernan.webp",
    theme: "fernan",
    url: "https://fernan.club",
    websiteUrl: "https://fernan.club",
    discordUrl: "https://alts.fernan.club",
    paymentMethods: [
      "Litecoin",
      "Card",
      "Crypto",
      "Paysafecard",
      "Apple Pay",
      "Google Pay",
      "PayPal",
      "WeChat Pay",
      "Alipay",
    ],
    startDate: "Jul 2025",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.fernan.nfa.summary",
        badges: ["affiliate", "instant-delivery"],
        price: "5¢+",
        priceValue: 0.05,
        couponCode: "SOULFIRE",
        couponDiscount: "offers.tenPercentOff",
        priceDetails: "providers.accounts.fernan.nfa.priceDetails",
      },
      "mfa-accounts": {
        summary: "providers.accounts.fernan.mfa.summary",
        badges: ["affiliate", "instant-delivery"],
        price: "$4.00+",
        priceValue: 4,
        couponCode: "SOULFIRE",
        couponDiscount: "offers.tenPercentOff",
        priceDetails: "providers.accounts.fernan.mfa.priceDetails",
      },
    },
  },
  {
    slug: "atomic-nfas",
    name: "Atomic NFAs",
    logo: "/accounts/atomic-nfas.webp",
    // The mysellauth.com storefront went offline on 2026-11-16. The shop
    // still sells through its Discord.
    url: "https://dsc.gg/atomicnfas",
    discordUrl: "https://dsc.gg/atomicnfas",
    startDate: "Jan 2026",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.atomic-nfas.nfa.summary",
        badges: ["instant-delivery", "bulk-discount"],
        // A per-credit price is not a per-account price, so it is not
        // sorted or published as one.
        price: "providers.accounts.atomic-nfas.nfa.price",
        couponCode: "SOULFIRE",
        couponDiscount: "offers.tenPercentOff",
        priceDetails: "providers.accounts.atomic-nfas.nfa.priceDetails",
      },
    },
  },
  {
    slug: "luma-mfa",
    name: "Luma MFA",
    logo: "/accounts/luma.png",
    url: "https://discord.gg/5Wc4tA2ypY",
    paymentMethods: ["Crypto", "PayPal"],
    startDate: "Nov 2025",
    listings: {
      "mfa-accounts": {
        summary: "providers.accounts.luma-mfa.mfa.summary",
        badges: ["high-quality", "instant-delivery", "12h-warranty"],
        price: "$5.00",
        priceValue: 5,
        couponCode: "SOULFIRE",
        couponDiscount: "offers.fivePercentOff",
      },
    },
  },
  {
    slug: "nicealts",
    name: "Nicealts",
    logo: "/accounts/nicealts.png",
    url: "https://nicealts.com",
    websiteUrl: "https://nicealts.com",
    trustpilotUrl: "https://www.trustpilot.com/review/nicealts.com",
    paymentMethods: [
      "Card",
      "Amazon Pay",
      "Apple Pay",
      "Google Pay",
      "Crypto",
      "Link",
    ],
    startDate: "Mar 2025",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.nicealts.nfa.summary",
        badges: ["high-quality", "instant-delivery", "bulk-discount"],
        price: "5-10¢",
        priceValue: 0.05,
      },
      "mfa-accounts": {
        summary: "providers.accounts.nicealts.mfa.summary",
        badges: [],
        price: "$6.00+",
        priceValue: 6,
        priceDetails: "providers.accounts.nicealts.mfa.priceDetails",
      },
    },
  },
  {
    slug: "aqua-mfa",
    name: "Aqua MFA",
    logo: "/accounts/aquamfa.png",
    url: "https://aquamc.club/auth/register?ref=142997f7-9639-4e85-8678-069db27545f4",
    websiteUrl:
      "https://aquamc.club/auth/register?ref=142997f7-9639-4e85-8678-069db27545f4",
    discordUrl: "https://discord.gg/87XFhsS35V",
    paymentMethods: ["BLIK", "Crypto", "Card"],
    startDate: "Aug 2025",
    listings: {
      "mfa-accounts": {
        summary: "providers.accounts.aqua-mfa.mfa.summary",
        badges: ["high-quality", "instant-delivery", "lifetime-warranty"],
        price: "$4.00-$5.50",
        priceValue: 4,
        couponCode: "SOULFIRE",
        couponDiscount: "offers.fivePercentOff",
      },
    },
  },
  {
    slug: "4d4p-shop",
    name: "4D4P Shop",
    logo: "/accounts/4d4p.webp",
    url: "https://4d4pshop.com/products/minecraft-accounts",
    websiteUrl: "https://4d4pshop.com",
    discordUrl: "https://discord.com/invite/4d4pshop",
    trustpilotUrl: "https://www.trustpilot.com/review/4d4pshop.com",
    paymentMethods: [
      "Card",
      "Apple Pay",
      "Google Pay",
      "Crypto",
      "Binance Gift Card (PayPal/Paysafecard/Skrill)",
    ],
    socialLinks: [{ platform: "telegram", url: "https://t.me/shop4d4ps" }],
    startDate: "Jan 2019",
    listings: {
      "mfa-accounts": {
        summary: "providers.accounts.4d4p-shop.mfa.summary",
        badges: ["high-quality", "instant-delivery", "lifetime-warranty"],
        price: "$7.50+",
        priceValue: 7.5,
        couponCode: "SOULFIRE",
        couponDiscount: "offers.fivePercentOff",
        priceDetails: "providers.accounts.4d4p-shop.mfa.priceDetails",
      },
    },
  },
  {
    slug: "alts-fast",
    name: "AltsMC",
    logo: "/accounts/altsmc.png",
    theme: "altsmc",
    url: "https://altsmc.com/?referral=SOULFIRE",
    websiteUrl: "https://altsmc.com",
    discordUrl: "https://discord.gg/alts-mc",
    paymentMethods: ["Crypto"],
    socialLinks: [{ platform: "telegram", url: "https://t.me/altsfast" }],
    startDate: "May 2026",
    listings: {
      "mfa-accounts": {
        summary: "providers.accounts.alts-fast.mfa.summary",
        badges: ["affiliate", "high-quality", "instant-delivery"],
        price: "$4.99+",
        priceValue: 4.99,
        linkDiscountMessage:
          "providers.accounts.alts-fast.mfa.linkDiscountMessage",
        priceDetails: "providers.accounts.alts-fast.mfa.priceDetails",
      },
    },
  },
  {
    slug: "zzxgp",
    name: "ZZXGP",
    logo: "/accounts/zzxgp.png",
    url: "https://zzxgp.me",
    websiteUrl: "https://shop.zzxgp.me",
    discordUrl: "https://discord.zzxgp.me",
    paymentMethods: ["Crypto"],
    startDate: "Dec 2025",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.zzxgp.nfa.summary",
        badges: ["instant-delivery"],
        price: "providers.accounts.zzxgp.nfa.price",
        priceValue: 0.08,
        priceDetails: "providers.accounts.zzxgp.nfa.priceDetails",
      },
    },
  },
  {
    slug: "yyy",
    name: "YYY",
    logo: "/accounts/yyy.png",
    url: "https://discord.gg/rmxayvwc5K",
    paymentMethods: ["Discord checkout"],
    startDate: "Apr 2025",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.yyy.nfa.summary",
        badges: ["high-quality", "instant-delivery"],
        price: "10¢",
        priceValue: 0.1,
      },
    },
  },
  {
    slug: "mog-alts",
    name: "Mog Alts",
    logo: "/accounts/mogalts.png",
    url: "https://mogalts.win",
    websiteUrl: "https://mogalts.win",
    discordUrl: "https://discord.gg/mogalts",
    paymentMethods: [
      "Apple Pay",
      "Google Pay",
      "Crypto",
      "Card",
      "Bancontact",
      "EPS",
      "Cash App",
      "Bank Transfer",
    ],
    startDate: "Nov 2025",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.mog-alts.nfa.summary",
        badges: ["instant-delivery", "bulk-discount"],
        // A per-credit price is not a per-account price, so it is not
        // sorted or published as one.
        price: "providers.accounts.mog-alts.nfa.price",
        priceDetails: "providers.accounts.mog-alts.nfa.priceDetails",
      },
    },
  },
  {
    slug: "localts",
    name: "Localts",
    promotedUntil: "2027-03-28T14:42:46+02:00",
    logo: "/accounts/localts.png",
    theme: "localts",
    url: "https://localts.store/?campaign=soulfire",
    websiteUrl: "https://localts.info",
    discordUrl: "https://invite.localts.store",
    trustpilotUrl: "https://www.trustpilot.com/review/localts.store",
    paymentMethods: [
      "Crypto",
      "Card",
      "Apple Pay",
      "Google Pay",
      "Link",
      "Amazon Pay",
    ],
    startDate: "Jun 2023",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.localts.nfa.summary",
        badges: ["partner", "affiliate", "high-quality", "instant-delivery"],
        price: "12-18¢",
        priceValue: 0.12,
        linkDiscountMessage:
          "providers.accounts.localts.nfa.linkDiscountMessage",
        priceDetails: "providers.accounts.localts.nfa.priceDetails",
      },
      "mfa-accounts": {
        summary: "providers.accounts.localts.mfa.summary",
        badges: ["partner", "affiliate", "high-quality", "instant-delivery"],
        price: "$5.99+",
        priceValue: 5.99,
        linkDiscountMessage:
          "providers.accounts.localts.nfa.linkDiscountMessage",
        priceDetails: "providers.accounts.localts.mfa.priceDetails",
      },
    },
  },
  {
    slug: "skycron",
    name: "Skycron",
    logo: "/accounts/skycron.png",
    // The mysellauth.com storefront went offline on 2026-11-16. The shop
    // still sells through its Discord.
    url: "https://discord.gg/5sZNDb4UMy",
    discordUrl: "https://discord.gg/5sZNDb4UMy",
    paymentMethods: ["Crypto", "PayPal", "Rewarble Gift Card (Card)"],
    startDate: "Feb 2026",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.skycron.nfa.summary",
        badges: ["instant-delivery"],
        // A subscription has no per-account price to sort or publish.
        price: "common.subscription",
        couponCode: "SOULFIRE",
        couponDiscount: "offers.fivePercentOff",
        priceDetails: "providers.accounts.skycron.nfa.priceDetails",
      },
    },
  },
  {
    slug: "lunaralts",
    name: "LunarAlts",
    logo: "/accounts/lunaralts.png",
    url: "https://lunaralts.xyz",
    websiteUrl: "https://lunaralts.xyz",
    discordUrl: "https://discord.gg/aeuY56KBrG",
    paymentMethods: ["Crypto"],
    startDate: "May 2026",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.lunaralts.nfa.summary",
        badges: ["high-quality", "instant-delivery"],
        price: "2-10¢",
        priceValue: 0.02,
        priceDetails: "providers.accounts.lunaralts.nfa.priceDetails",
      },
    },
  },
  {
    slug: "kynoselling",
    name: "KynoSelling",
    logo: "/accounts/kynoselling.png",
    url: "https://kynoselling.xyz/?ref=SOULFIRE",
    websiteUrl: "https://kynoselling.xyz/?ref=SOULFIRE",
    discordUrl: "https://kynoselling.xyz/discord",
    paymentMethods: ["Crypto (LTC, BTC, SOL)", "Card"],
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.kynoselling.nfa.summary",
        badges: [
          "affiliate",
          "instant-delivery",
          "high-quality",
          "replacement-warranty",
        ],
        price: "3-20¢",
        priceValue: 0.03,
        couponCode: "SOULFIRE10",
        couponDiscount: "offers.tenPercentOff",
        priceDetails: "providers.accounts.kynoselling.nfa.priceDetails",
      },
    },
  },
  // Verified 2026-11-01. Sources and limitations: docs/account-shop-research.md.
  {
    slug: "altsgreat",
    name: "AltsGreat",
    logo: "/accounts/altsgreat.png",
    url: "https://altsgreat.com/categories/minecraft-accounts",
    websiteUrl: "https://altsgreat.com",
    trustpilotUrl: "https://www.trustpilot.com/review/altsgreat.com",
    paymentMethods: ["Card", "Crypto"],
    listings: {
      "mfa-accounts": {
        summary: "providers.accounts.altsgreat.mfa.summary",
        badges: [],
        price: "$6.99+",
        priceValue: 6.99,
        priceDetails: "providers.accounts.altsgreat.mfa.priceDetails",
      },
    },
  },
  {
    slug: "fastalts",
    name: "FastAlts",
    logo: "/accounts/fastalts.svg",
    url: "https://fastalts.com/minecraft/account",
    websiteUrl: "https://fastalts.com",
    trustpilotUrl: "https://www.trustpilot.com/review/fastalts.com",
    paymentMethods: ["Visa", "Mastercard", "Apple Pay", "Google Pay"],
    socialLinks: [{ platform: "email", url: "mailto:support@fastalts.com" }],
    listings: {
      "mfa-accounts": {
        summary: "providers.accounts.fastalts.mfa.summary",
        badges: ["instant-delivery", "replacement-warranty"],
        price: "$18.99+",
        priceValue: 18.99,
        priceDetails: "providers.accounts.fastalts.mfa.priceDetails",
      },
    },
  },
  {
    slug: "eldorado",
    name: "Eldorado",
    logo: "/accounts/eldorado.png",
    url: "https://www.eldorado.gg/minecraft-accounts/a/61-1-0",
    websiteUrl: "https://www.eldorado.gg",
    trustpilotUrl: "https://www.trustpilot.com/review/eldorado.gg",
    paymentMethods: [
      "Card",
      "Apple Pay",
      "Google Pay",
      "PayPal",
      "Crypto",
      "Klarna",
      "BLIK",
      "Cash App",
      "Alipay",
      "PIX",
      "Local methods",
    ],
    socialLinks: [
      { platform: "x", url: "https://x.com/EldoradoGg" },
      {
        platform: "youtube",
        url: "https://www.youtube.com/@Eldorado.gg_Official",
      },
      { platform: "tiktok", url: "https://www.tiktok.com/@eldoradogg1" },
      {
        platform: "instagram",
        url: "https://www.instagram.com/eldoradogg_official/",
      },
      {
        platform: "facebook",
        url: "https://www.facebook.com/eldoradogg.official/",
      },
    ],
    startDate: "2018",
    listings: {
      "mfa-accounts": {
        summary: "providers.accounts.eldorado.mfa.summary",
        badges: [],
        price: "common.variesBySeller",
        priceDetails: "providers.accounts.eldorado.mfa.priceDetails",
      },
    },
  },
  {
    slug: "g2g",
    name: "G2G",
    logo: "/accounts/g2g.png",
    theme: "g2g",
    // SoulFire affiliate reflink for the Minecraft accounts category.
    url: "https://www.g2g.com/r/f9dcd2c282ff4d989cc083c4bed2424a",
    websiteUrl: "https://www.g2g.com",
    trustpilotUrl: "https://www.trustpilot.com/review/www.g2g.com",
    paymentMethods: [
      "Card",
      "PayPal",
      "Apple Pay",
      "Google Pay",
      "Crypto",
      "Skrill",
      "Payoneer",
      "Bank Transfer",
      "Local methods",
    ],
    socialLinks: [
      { platform: "instagram", url: "https://www.instagram.com/g2g_global/" },
      { platform: "facebook", url: "https://www.facebook.com/G2Gdotcom" },
      { platform: "x", url: "https://x.com/G2Gdotcom" },
    ],
    startDate: "2013",
    listings: {
      "mfa-accounts": {
        summary: "providers.accounts.g2g.mfa.summary",
        badges: ["affiliate", "replacement-warranty"],
        price: "common.variesBySeller",
        priceDetails: "providers.accounts.g2g.mfa.priceDetails",
      },
    },
  },
  {
    slug: "gameboost",
    name: "GameBoost",
    logo: "/accounts/gameboost.png",
    url: "https://gameboost.com/minecraft/accounts",
    websiteUrl: "https://gameboost.com",
    discordUrl: "https://discord.gg/gameboost",
    trustpilotUrl: "https://www.trustpilot.com/review/gameboost.com",
    paymentMethods: [
      "Card",
      "Apple Pay",
      "Google Pay",
      "Klarna",
      "Bank Transfer",
      "Paysafecard",
      "Crypto",
      "Skrill",
      "Neteller",
    ],
    socialLinks: [
      {
        platform: "facebook",
        url: "https://www.facebook.com/GlobalGamingServices",
      },
      {
        platform: "instagram",
        url: "https://www.instagram.com/official.gameboost/",
      },
      { platform: "x", url: "https://x.com/GameBoostCom" },
      {
        platform: "youtube",
        url: "https://www.youtube.com/@GameBoostOfficial",
      },
      { platform: "tiktok", url: "https://www.tiktok.com/@official.gameboost" },
      { platform: "email", url: "mailto:support@gameboost.com" },
    ],
    listings: {
      "mfa-accounts": {
        summary: "providers.accounts.gameboost.mfa.summary",
        badges: ["replacement-warranty"],
        price: "common.variesBySeller",
        priceDetails: "providers.accounts.gameboost.mfa.priceDetails",
      },
    },
  },
  {
    slug: "shibamc",
    name: "Shiba MC",
    logo: "/accounts/shibamc.png",
    theme: "shibamc",
    url: "https://shibamc.club/shop/minecraft",
    websiteUrl: "https://shibamc.club",
    discordUrl: "https://discord.gg/n2mQmJpxS",
    paymentMethods: ["Crypto (USDT TRC-20, USDC Polygon, LTC, BTC, ETH)"],
    socialLinks: [{ platform: "email", url: "mailto:contact@shibamc.club" }],
    startDate: "Jul 2026",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.shibamc.nfa.summary",
        badges: ["instant-delivery", "replacement-warranty", "bulk-discount"],
        price: "$0.08+",
        priceValue: 0.08,
        couponCode: "SOULFIRE",
        couponDiscount: "offers.tenPercentOff",
        priceDetails: "providers.accounts.shibamc.nfa.priceDetails",
      },
      "mfa-accounts": {
        summary: "providers.accounts.shibamc.mfa.summary",
        badges: ["instant-delivery", "replacement-warranty", "bulk-discount"],
        price: "$6.00+",
        priceValue: 6,
        couponCode: "SOULFIRE",
        couponDiscount: "offers.tenPercentOff",
        priceDetails: "providers.accounts.shibamc.mfa.priceDetails",
      },
    },
  },
  {
    slug: "blatantmp",
    name: "Blatant Marketplace",
    logo: "/accounts/blatantmp.png",
    url: "https://blatantmp.sellauth.com",
    websiteUrl: "https://blatantmp.sellauth.com",
    discordUrl: "https://discord.gg/cheapmfa",
    paymentMethods: ["Crypto (LTC)", "PayPal"],
    startDate: "Nov 2026",
    listings: {
      "mfa-accounts": {
        summary: "providers.accounts.blatantmp.mfa.summary",
        badges: [],
        // Marketplace prices vary by seller, so they are not sorted.
        price: "common.variesBySeller",
        priceDetails: "providers.accounts.blatantmp.mfa.priceDetails",
      },
    },
  },
  {
    slug: "agartha",
    name: "Agartha+",
    logo: "/accounts/agartha.png",
    url: "https://agartha.plus",
    websiteUrl: "https://agartha.plus",
    discordUrl: "https://agartha.plus/discord",
    paymentMethods: [
      "Litecoin (LTC)",
      "DonutSMP money",
      "Eldorado",
      "Apple Gift Cards",
    ],
    startDate: "Apr 2026",
    listings: {
      "nfa-accounts": {
        summary: "providers.accounts.agartha.nfa.summary",
        badges: ["instant-delivery", "replacement-warranty"],
        price: "22-30¢",
        priceValue: 0.22,
        priceDetails: "providers.accounts.agartha.nfa.priceDetails",
      },
      "mfa-accounts": {
        summary: "providers.accounts.agartha.mfa.summary",
        badges: ["instant-delivery", "replacement-warranty"],
        price: "$7.50",
        priceValue: 7.5,
        priceDetails: "providers.accounts.agartha.mfa.priceDetails",
      },
    },
  },
];

export function getShopBySlug(slug: string): Shop | undefined {
  return SHOPS.find((shop) => shop.slug === slug);
}

export const PROVIDERS: Provider[] = (
  ["nfa-accounts", "mfa-accounts"] as const
).flatMap((category) =>
  SHOPS.flatMap((shop) => {
    const { listings, ...shopFields } = shop;
    const listing = listings[category];
    if (!listing) return [];
    return [
      {
        ...shopFields,
        category,
        ...listing,
      },
    ];
  }),
);
