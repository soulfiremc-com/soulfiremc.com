import { Effect } from "effect";
import { prefetchQuery, runWebsiteEffect } from "@/lib/effect-runtime";
import { translate, resolveMessage, type MessageKey } from "@/lib/messages";
import { isLocale, localizePath, type Locale } from "@/lib/i18n";
import {
  formatProviderSince,
  localizeProviderData,
  providerSinceIsoDate,
} from "@/lib/provider-i18n";
import { useT, useLocale } from "@/lib/i18n-react";
import { discordEmbedScript } from "@/lib/discord-embed";
import { SiDiscord, SiTrustpilot } from "@icons-pack/react-simple-icons";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import {
  CatchBoundary,
  createFileRoute,
  Link,
  notFound,
} from "@tanstack/react-router";
import {
  ArrowLeft,
  Calendar,
  ChevronRight,
  ExternalLink,
  Globe,
  Users,
} from "lucide-react";
import { Suspense } from "react";
import type { BreadcrumbList, Product, WebPage, WithContext } from "schema-dts";
import { CouponCode, LinkDiscountNotice } from "@/components/coupon-code";
import { partnerLinkProps } from "@/lib/outbound-links";
import { Image } from "@/components/image";
import { ProviderInfoPopover } from "@/components/provider-info-popover";
import { ItemReviewsSection } from "@/components/item-reviews-section";
import { JsonLd } from "@/components/json-ld";
import { PaymentMethods } from "@/components/payment-methods";
import { ProviderThemeDecoration } from "@/components/provider-theme-decoration";
import { ReviewSummaryBadge } from "@/components/review-summary-badge";
import { SiteShell } from "@/components/site-shell";
import {
  type SocialLink,
  SocialLinkButtons,
} from "@/components/social-link-buttons";
import { Badge as UiBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  BADGE_CONFIG,
  type Badge,
  CATEGORY_CONFIG,
  FILTER_CATEGORIES,
  getDiscordInviteUrl,
  getShopBySlug,
  PROVIDER_THEMES,
  PROVIDERS,
  type Provider,
  type Shop,
} from "@/lib/accounts-data";
import {
  getListingOffer,
  getShopAggregateOffer,
  hasLiveStock,
} from "@/lib/accounts-offers";
import {
  accountDiscordInviteQueryOptions,
  accountLiveShopDataQueryOptions,
} from "@/lib/accounts-queries";
import type { DiscordInviteResponse } from "@/lib/discord";
import { getAccountPageImage } from "@/lib/og";
import {
  emptyReviewSummary,
  getReviewSummaryStatus,
  getAggregateRatingJsonLd,
  getReviewJsonLd,
} from "@/lib/review-core";
import { reviewsQueryOptions } from "@/lib/reviews-query";
import { useHydratedQueryResult } from "@/hooks/use-hydrated-query-result";
import { getCanonicalLinks, getPageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";

function DiscordMemberBadge({
  info,
  pending,
}: {
  info: DiscordInviteResponse | null | undefined;
  pending: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  if (pending) {
    return (
      <Skeleton
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Skeleton renders a div, and the status role announces the loading state
        role="status"
        aria-label={t("providers.accounts.loadingDiscordMemberCount")}
        className="h-5 w-16"
      />
    );
  }

  if (!info?.approximate_member_count) {
    return (
      <UiBadge variant="discord">
        <Users />
        {t("providers.accounts.unknown")}
      </UiBadge>
    );
  }

  return (
    <ProviderInfoPopover
      trigger={
        <UiBadge
          variant="discord"
          aria-label={t("providers.accounts.members", {
            count: info.approximate_member_count.toLocaleString(locale),
          })}
          className="cursor-help"
        >
          <Users />
          {new Intl.NumberFormat(locale, {
            notation: "compact",
            maximumFractionDigits: 1,
          }).format(info.approximate_member_count)}
        </UiBadge>
      }
    >
      {info.guild?.name && <p className="font-medium">{info.guild.name}</p>}
      <p>
        {t("providers.accounts.members", {
          count: info.approximate_member_count.toLocaleString(locale),
        })}
      </p>
      {info.approximate_presence_count ? (
        <p className="text-success">
          {t("providers.accounts.online", {
            count: info.approximate_presence_count.toLocaleString(locale),
          })}
        </p>
      ) : null}
    </ProviderInfoPopover>
  );
}

type AccountDetailPageData = {
  breadcrumbJsonLd: WithContext<BreadcrumbList>;
  pageJsonLd: WithContext<WebPage>;
  productJsonLd: WithContext<Product>;
  providers: Provider[];
  shop: Shop;
};

function getAccountDetailPageData(
  shop: Shop,
  locale: Locale,
): AccountDetailPageData {
  // Show listings in the same category order as the shop list.
  const providers = PROVIDERS.filter(
    (provider) => provider.slug === shop.slug,
  ).toSorted(
    (a, b) =>
      FILTER_CATEGORIES.indexOf(a.category) -
      FILTER_CATEGORIES.indexOf(b.category),
  );
  const dateCreated = shop.startDate
    ? providerSinceIsoDate(shop.startDate)
    : undefined;
  const productJsonLd: WithContext<Product> = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `https://soulfiremc.com/get-accounts/${shop.slug}#product`,
    name: shop.name,
    description: providers
      .map((provider) => translate(locale, provider.summary))
      .join(" "),
    image: shop.logo
      ? `https://soulfiremc.com${shop.logo}`
      : "https://soulfiremc.com/logo.png",
    brand: {
      "@type": "Brand",
      name: shop.name,
    },
    url: `https://soulfiremc.com/get-accounts/${shop.slug}`,
    category: "providers.accounts.minecraftAccounts",
    ...(dateCreated && { dateCreated }),
  };

  const breadcrumbJsonLd: WithContext<BreadcrumbList> = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "@id": `https://soulfiremc.com/get-accounts/${shop.slug}#breadcrumb`,
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "nav.home",
        item: "https://soulfiremc.com",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "common.getAccounts",
        item: "https://soulfiremc.com/get-accounts",
      },
      {
        "@type": "ListItem",
        position: 3,
        name: shop.name,
        item: `https://soulfiremc.com/get-accounts/${shop.slug}`,
      },
    ],
  };

  const pageJsonLd: WithContext<WebPage> = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `https://soulfiremc.com/get-accounts/${shop.slug}#webpage`,
    name: translate(locale, "providers.accounts.minecraftAltShop", {
      provider: shop.name,
    }),
    description: providers
      .map((provider) => translate(locale, provider.summary))
      .join(" "),
    url: `https://soulfiremc.com/get-accounts/${shop.slug}`,
    inLanguage: "en-US",
    breadcrumb: {
      "@id": `https://soulfiremc.com/get-accounts/${shop.slug}#breadcrumb`,
    },
    mainEntity: {
      "@id": `https://soulfiremc.com/get-accounts/${shop.slug}#product`,
    },
    isPartOf: {
      "@type": "WebSite",
      name: "SoulFire",
      url: "https://soulfiremc.com",
    },
  };

  return {
    breadcrumbJsonLd: localizeProviderData(breadcrumbJsonLd, locale),
    pageJsonLd: localizeProviderData(pageJsonLd, locale),
    productJsonLd: localizeProviderData(productJsonLd, locale),
    providers,
    shop,
  };
}

function AccountProductSeoEnrichment({
  data,
}: {
  data: AccountDetailPageData;
}) {
  const locale = useLocale();
  const { data: reviews } = useSuspenseQuery(
    reviewsQueryOptions({
      itemType: "account",
      slugs: [data.shop.slug],
      includeWrittenReviews: true,
    }),
  );
  const { data: liveShopData } = useSuspenseQuery(
    accountLiveShopDataQueryOptions(data.shop.slug),
  );
  const reviewSummary =
    reviews.summaries[data.shop.slug] ?? emptyReviewSummary();
  const aggregateRating = getAggregateRatingJsonLd(reviewSummary);
  const reviewJsonLd = reviews.writtenReviews
    ? getReviewJsonLd(reviews.writtenReviews.entries)
    : undefined;
  const aggregateOffer = getShopAggregateOffer(data.shop, liveShopData);
  const enrichedProductJsonLd = {
    ...data.productJsonLd,
    ...(aggregateRating ? { aggregateRating } : {}),
    ...(reviewJsonLd ? { review: reviewJsonLd } : {}),
    ...(aggregateOffer
      ? { offers: localizeProviderData(aggregateOffer, locale) }
      : {}),
  } satisfies WithContext<Product>;

  return <JsonLd data={enrichedProductJsonLd} />;
}

function ProviderBadge({
  badge,
  classNameOverride,
}: {
  badge: Badge;
  classNameOverride?: string | undefined;
}) {
  const t = useT();
  const config = BADGE_CONFIG[badge];
  return (
    <ProviderInfoPopover
      trigger={
        <UiBadge
          variant="soft"
          className={cn(
            "cursor-help",
            /* oxlint-disable shadcn/require-static-classes -- Classes come from a finite provider or badge theme map. */
            classNameOverride ?? config.className,
            /* oxlint-enable shadcn/require-static-classes */
          )}
        >
          {config.icon}
          {t(config.label)}
        </UiBadge>
      }
    >
      <p>{t(config.description)}</p>
    </ProviderInfoPopover>
  );
}

function ShopLogo({ src, name }: { src?: string | undefined; name: string }) {
  const t = useT();
  if (src) {
    return (
      <Image
        src={src}
        alt={t("providers.accounts.logo", { provider: name })}
        fill
        sizes="(min-width: 640px) 80px, 56px"
        breakpoints={[56, 112, 168]}
        className="size-full object-contain p-3"
      />
    );
  }

  return (
    <div className="flex size-full items-center justify-center bg-linear-to-br from-primary/20 to-primary/5 text-4xl font-bold text-primary">
      {name.charAt(0).toUpperCase()}
    </div>
  );
}

function SocialLinks({
  className,
  links,
  partnerId,
}: {
  className?: string | undefined;
  links?: SocialLink[] | undefined;
  partnerId: string;
}) {
  if (!links?.length) {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-2">
      <SocialLinkButtons
        links={links}
        className={className}
        partnerLink={{
          partnerId,
          category: "account",
          placement: "get_accounts.social",
        }}
      />
    </div>
  );
}

export const Route = createFileRoute("/{-$lang}/get-accounts/$slug")({
  loader: ({ context, params }) =>
    runWebsiteEffect(
      Effect.gen(function* () {
        const shop = yield* Effect.fromNullishOr(
          getShopBySlug(params.slug),
        ).pipe(Effect.mapError(() => notFound()));
        const data = getAccountDetailPageData(
          shop,
          isLocale(params.lang) ? params.lang : "en",
        );
        void prefetchQuery(() =>
          context.queryClient.query(
            accountLiveShopDataQueryOptions(data.shop.slug),
          ),
        );
        void prefetchQuery(() =>
          context.queryClient.query(
            accountDiscordInviteQueryOptions(data.shop.slug),
          ),
        );
        void prefetchQuery(() =>
          context.queryClient.query(
            reviewsQueryOptions({
              itemType: "account",
              slugs: [data.shop.slug],
              includeWrittenReviews: true,
            }),
          ),
        );
        return data;
      }),
    ),
  head: ({ loaderData, params }) => {
    const locale = isLocale(params.lang) ? params.lang : "en";
    const t = (message: MessageKey, values?: Record<string, string | number>) =>
      translate(locale, message, values);
    const data = loaderData;

    if (!data) {
      return { meta: [] };
    }

    return {
      meta: getPageMeta({
        title: t("providers.accounts.minecraftAltShop", {
          provider: data.shop.name,
        }),
        description: data.providers
          .map((provider) => t(provider.summary))
          .join(" "),
        path: `/get-accounts/${data.shop.slug}`,
        locale,
        imageUrl: getAccountPageImage(data.shop.slug, locale).url,
        imageAlt: t("providers.accounts.preview", { provider: data.shop.name }),
      }),
      links: getCanonicalLinks(`/get-accounts/${data.shop.slug}`, locale),
      scripts: discordEmbedScript({
        title: data.shop.name,
        description: data.providers
          .map(
            (provider) =>
              `${t(provider.summary)} · ${resolveMessage(locale, provider.price)}${provider.couponCode ? ` · ${t("providers.accounts.coupon", { code: provider.couponCode })}` : ""}`,
          )
          .join("\n"),
        url: `https://soulfiremc.com${localizePath(`/get-accounts/${data.shop.slug}`, locale)}`,
        label: t("providers.accounts.viewProvider"),
        thumbnail: data.shop.logo
          ? new URL(data.shop.logo, "https://soulfiremc.com").href
          : undefined,
        links: [
          { label: t("providers.accounts.visitShop"), url: data.shop.url },
          ...(data.shop.discordUrl
            ? [{ label: t("social.discord"), url: data.shop.discordUrl }]
            : []),
        ],
      }),
    };
  },
  component: AccountDetailPage,
});

function AccountDetailPage() {
  const t = useT();
  const locale = useLocale();
  const data = Route.useLoaderData();
  const theme = data.shop.theme ? PROVIDER_THEMES[data.shop.theme] : undefined;
  const affiliateBadgeClassName =
    data.shop.theme === "localts" ? theme?.badge : undefined;
  const discordInviteUrl = getDiscordInviteUrl(data.shop);
  const singleListing =
    data.providers.length === 1 ? data.providers[0] : undefined;
  const showsStock = hasLiveStock(data.shop);
  const shopLink = { partnerId: data.shop.slug, category: "account" } as const;
  const shopIsAffiliate = data.providers.some((provider) =>
    provider.badges.includes("affiliate"),
  );
  const reviewsQuery = useHydratedQueryResult(
    useQuery(
      reviewsQueryOptions({
        itemType: "account",
        slugs: [data.shop.slug],
        includeWrittenReviews: true,
      }),
    ),
  );
  const reviewSummary =
    reviewsQuery.data?.summaries[data.shop.slug] ?? emptyReviewSummary();
  const liveShopDataQuery = useHydratedQueryResult(
    useQuery(accountLiveShopDataQueryOptions(data.shop.slug)),
  );
  const discordInviteQuery = useHydratedQueryResult(
    useQuery(accountDiscordInviteQueryOptions(data.shop.slug)),
  );

  return (
    <SiteShell>
      <main className="mx-auto flex w-full max-w-(--fd-layout-width) flex-col gap-8 px-4 py-12">
        <JsonLd data={data.pageJsonLd} />
        {/* A failed review or stock request must not replace the page. */}
        <CatchBoundary
          getResetKey={() => data.shop.slug}
          errorComponent={() => <JsonLd data={data.productJsonLd} />}
        >
          <Suspense fallback={<JsonLd data={data.productJsonLd} />}>
            <AccountProductSeoEnrichment data={data} />
          </Suspense>
        </CatchBoundary>
        <JsonLd data={data.breadcrumbJsonLd} />

        <nav className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Link
            to="/{-$lang}"
            activeOptions={{ exact: true }}
            className="transition-colors hover:text-foreground"
          >
            {t("nav.home")}
          </Link>
          <ChevronRight className="size-3.5" />
          <Link
            to="/{-$lang}/get-accounts"
            activeOptions={{ exact: true }}
            className="transition-colors hover:text-foreground"
          >
            {t("common.getAccounts")}
          </Link>
          <ChevronRight className="size-3.5" />
          <span aria-current="page" className="truncate text-foreground">
            {data.shop.name}
          </span>
        </nav>

        <Card
          className={cn(
            "relative gap-5 overflow-hidden p-6",
            /* oxlint-disable shadcn/require-static-classes -- Provider themes are a finite class map. */
            theme && ["ring-2", theme.ring, theme.bg, theme.cardShadow],
            /* oxlint-enable shadcn/require-static-classes */
          )}
        >
          <ProviderThemeDecoration theme={data.shop.theme} />
          <div className="relative flex flex-col gap-4">
            {/* On phones the logo sits beside the name and the details use
                the full card width. From "sm" up they line up with the name. */}
            <div className="flex items-center gap-4 sm:items-start sm:gap-6">
              <div
                className={cn(
                  "relative size-14 shrink-0 overflow-hidden rounded-xl bg-muted sm:size-20",
                  theme?.logo,
                )}
              >
                <ShopLogo src={data.shop.logo} name={data.shop.name} />
              </div>
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 sm:min-h-20">
                <h1 className="text-3xl font-bold tracking-tight wrap-break-word sm:text-4xl">
                  {data.shop.name}
                </h1>
                {data.shop.startDate ? (
                  <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                    <Calendar className="size-3.5" />
                    {t("providers.accounts.since", {
                      date: formatProviderSince(data.shop.startDate, locale),
                    })}
                  </span>
                ) : null}
                {/* Shops without a Discord server have no member count. */}
                {discordInviteUrl ? (
                  <DiscordMemberBadge
                    info={discordInviteQuery.data}
                    pending={discordInviteQuery.isPending}
                  />
                ) : null}
              </div>
            </div>
            <div className="flex flex-col gap-4 sm:pl-26">
              {/* A shop with several listings describes each one in its card. */}
              {singleListing ? (
                <p className="text-lg text-muted-foreground">
                  {t(singleListing.summary)}
                </p>
              ) : null}
              <PaymentMethods methods={data.shop.paymentMethods} />

              <div className="flex flex-wrap gap-2">
                <Button
                  render={
                    <a
                      href={data.shop.url}
                      {...partnerLinkProps({
                        ...shopLink,
                        placement: "get_accounts.page_primary",
                        isAffiliate: shopIsAffiliate,
                      })}
                    >
                      {t("common.getAccounts")}
                      <ExternalLink data-icon="inline-end" />
                    </a>
                  }
                  nativeButton={false}
                  size="lg"
                  className={
                    theme?.primaryButton /* oxlint-disable-line shadcn/require-static-classes -- Classes come from a finite provider or badge theme map. */
                  }
                />
                {data.shop.websiteUrl &&
                data.shop.websiteUrl !== data.shop.url ? (
                  <Button
                    render={
                      <a
                        href={data.shop.websiteUrl}
                        {...partnerLinkProps({
                          ...shopLink,
                          placement: "get_accounts.page_website",
                          isAffiliate: false,
                        })}
                      >
                        {t("providers.website")}
                        <Globe data-icon="inline-end" />
                      </a>
                    }
                    nativeButton={false}
                    variant="secondary"
                    size="lg"
                    className={
                      theme?.secondaryButton /* oxlint-disable-line shadcn/require-static-classes -- Classes come from a finite provider or badge theme map. */
                    }
                  />
                ) : null}
                {discordInviteUrl ? (
                  <Button
                    render={
                      <a
                        href={discordInviteUrl}
                        {...partnerLinkProps({
                          ...shopLink,
                          placement: "get_accounts.discord",
                          isAffiliate: false,
                        })}
                      >
                        Discord
                        <SiDiscord data-icon="inline-end" />
                      </a>
                    }
                    nativeButton={false}
                    variant="secondary"
                    size="lg"
                    className={
                      theme?.secondaryButton /* oxlint-disable-line shadcn/require-static-classes -- Classes come from a finite provider or badge theme map. */
                    }
                  />
                ) : null}
                {data.shop.trustpilotUrl ? (
                  <Button
                    render={
                      <a
                        href={data.shop.trustpilotUrl}
                        {...partnerLinkProps({
                          ...shopLink,
                          placement: "get_accounts.trustpilot",
                          isAffiliate: false,
                        })}
                      >
                        Trustpilot
                        <SiTrustpilot data-icon="inline-end" />
                      </a>
                    }
                    nativeButton={false}
                    variant="secondary"
                    size="lg"
                    className={
                      theme?.secondaryButton /* oxlint-disable-line shadcn/require-static-classes -- Classes come from a finite provider or badge theme map. */
                    }
                  />
                ) : null}
                <SocialLinks
                  links={data.shop.socialLinks}
                  partnerId={data.shop.slug}
                  className={
                    theme?.secondaryButton /* oxlint-disable-line shadcn/require-static-classes -- Classes come from a finite provider or badge theme map. */
                  }
                />
                <ReviewSummaryBadge
                  summary={reviewSummary}
                  status={getReviewSummaryStatus(reviewsQuery)}
                  href="#reviews"
                />
              </div>
            </div>
          </div>
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          {data.providers.map((provider) => {
            const listing = data.shop.listings[provider.category];
            if (!listing) {
              return null;
            }

            const liveOffer = getListingOffer(
              data.shop,
              provider.category,
              provider.priceValue,
              liveShopDataQuery.data,
            );
            const listingLink = {
              ...shopLink,
              isAffiliate: provider.badges.includes("affiliate"),
              inStock:
                liveOffer.availability === undefined
                  ? undefined
                  : liveOffer.availability === "https://schema.org/InStock",
            };

            return (
              <Card key={provider.category} className="gap-4 p-6">
                <div className="flex flex-col gap-2">
                  <h2 className="text-2xl font-semibold">
                    {t(CATEGORY_CONFIG[provider.category].label)}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {singleListing
                      ? t(CATEGORY_CONFIG[provider.category].description)
                      : t(provider.summary)}
                  </p>
                </div>
                {/* Visitors click the price notes to compare tiers, so they
                    open the same shop page as the buy button. */}
                <a
                  href={provider.url}
                  {...partnerLinkProps({
                    ...listingLink,
                    placement: "get_accounts.listing_price",
                  })}
                  tabIndex={-1}
                  className="group/price flex flex-col gap-4"
                >
                  <span className="text-3xl font-bold">
                    {resolveMessage(locale, provider.price)}
                  </span>
                  {provider.priceDetails ? (
                    <span className="text-sm text-muted-foreground transition-colors group-hover/price:text-foreground">
                      {t(provider.priceDetails)}
                    </span>
                  ) : null}
                </a>
                <div className="flex flex-wrap gap-2">
                  {listing.badges.map((badge) => (
                    <ProviderBadge
                      key={badge}
                      badge={badge}
                      classNameOverride={
                        badge === "affiliate"
                          ? affiliateBadgeClassName
                          : undefined
                      }
                    />
                  ))}
                </div>
                {provider.couponCode ? (
                  <CouponCode
                    code={provider.couponCode}
                    discount={provider.couponDiscount}
                  />
                ) : null}
                {provider.linkDiscountMessage ? (
                  <LinkDiscountNotice
                    message={provider.linkDiscountMessage}
                    href={provider.url}
                    partnerLink={{
                      ...listingLink,
                      placement: "get_accounts.listing_discount",
                    }}
                  />
                ) : null}
                {/* Only shops with a stock feed have a known availability. */}
                {showsStock &&
                (liveShopDataQuery.isPending || liveOffer.availability) ? (
                  <div className="text-sm text-muted-foreground">
                    {t("providers.accounts.availability")}{" "}
                    {liveShopDataQuery.isPending ? (
                      <Skeleton className="inline-block h-4 w-20 align-middle" />
                    ) : liveOffer.availability ===
                      "https://schema.org/OutOfStock" ? (
                      t("providers.accounts.outOfStock")
                    ) : (
                      t("providers.accounts.inStock")
                    )}
                  </div>
                ) : null}
                <Button
                  render={
                    <a
                      href={provider.url}
                      {...partnerLinkProps({
                        ...listingLink,
                        placement: "get_accounts.listing_buy",
                      })}
                    >
                      {t("providers.accounts.buy", {
                        category: t(CATEGORY_CONFIG[provider.category].label),
                      })}
                      <ExternalLink data-icon="inline-end" />
                    </a>
                  }
                  nativeButton={false}
                  // Keeps the buy buttons level when two listings sit side by side.
                  className="mt-auto"
                />
              </Card>
            );
          })}
        </div>

        <ItemReviewsSection
          itemType="account"
          itemName={data.shop.name}
          slug={data.shop.slug}
        />

        <Button
          render={
            <Link to="/{-$lang}/get-accounts">
              <ArrowLeft data-icon="inline-start" />
              {t("providers.accounts.browseAllAccountProviders")}
            </Link>
          }
          nativeButton={false}
          variant="muted"
          className="self-start"
        />
      </main>
    </SiteShell>
  );
}
