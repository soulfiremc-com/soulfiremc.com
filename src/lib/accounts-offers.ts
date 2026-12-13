import {
  Config,
  ConfigProvider,
  Effect,
  Schema,
  Array as EffectArray,
  Number as EffectNumber,
  Record as EffectRecord,
} from "effect";
import { HttpClientRequest } from "effect/http";
import { requestJson, type RequestOptions } from "@/lib/backend-http";
import { getCachedValue } from "@/lib/edge-cache";
import type { AggregateOffer, Offer } from "schema-dts";
import type { Category, Shop } from "@/lib/accounts-data";

const RAVEALTS_PRODUCTS_URL = "https://ravealts.com/api/store/products";
const LOCALTS_PRODUCTS_URL = "https://localts.store/v1/products";
const ALTSMC_PRODUCTS_URL = "https://altsmc.com/v1/products";
const NICEALTS_STOCK_URL = "https://app.nicealts.com/public/stock";
const ZZXGP_STOCK_URL = "https://zzxgp.me/api/public/stock";
// Nicealts keys stock by product ID. The NFA IDs are the ones its shop groups
// into the Hypixel, DonutSMP and Banned token tabs. 7 and 8 are its MFA
// products. Other IDs are not listed in its shop.
const NICEALTS_PRODUCT_CATEGORIES: Readonly<Record<string, Category>> = {
  "1": "nfa-accounts",
  "2": "nfa-accounts",
  "3": "nfa-accounts",
  "4": "nfa-accounts",
  "5": "nfa-accounts",
  "6": "nfa-accounts",
  "9": "nfa-accounts",
  "10": "nfa-accounts",
  "11": "nfa-accounts",
  "67": "nfa-accounts",
  "68": "nfa-accounts",
  "7": "mfa-accounts",
  "8": "mfa-accounts",
};
const OUT_OF_STOCK_THRESHOLD = 0;
const LIVE_SHOP_REQUEST_TIMEOUT_MS = 5000;
const LIVE_STOCK_CACHE_KEY_BASE =
  "https://soulfiremc.com/__internal/cache/providers/v1/stock";
const LIVE_STOCK_CACHE_TTL_SECONDS = 60;
const LIVE_STOCK_NEGATIVE_CACHE_TTL_SECONDS = 30;

const liveStockSchema = Schema.Struct({
  "nfa-accounts": Schema.optional(Schema.Finite),
  "mfa-accounts": Schema.optional(Schema.Finite),
});

type LiveStockByCategory = Partial<Record<Category, number | undefined>>;

export type LiveShopData = {
  stockByCategory?: LiveStockByCategory;
};

// Feeds are decoded per product, so one malformed product is skipped instead
// of hiding the whole shop's stock.
const productListSchema = Schema.Array(Schema.Unknown);

const altsmcProductsSchema = Schema.Struct({
  data: Schema.Struct({ products: productListSchema }),
});

const isAltsmcProduct = Schema.is(
  Schema.Struct({
    available_quantity: Schema.Finite,
    purchasable: Schema.Boolean,
    traits: Schema.Struct({
      delivery_type: Schema.String,
      edition: Schema.String,
    }),
  }),
);

const localtsProductsSchema = Schema.Struct({ products: productListSchema });

const isLocaltsProduct = Schema.is(
  Schema.Struct({ category: Schema.String, stock: Schema.Finite }),
);

// Localts names its account categories exactly. Other categories, such as
// VPNs and Skyblock coins, are not accounts.
const LOCALTS_CATEGORIES: Readonly<Record<string, Category>> = {
  "Minecraft (Non-Full Access)": "nfa-accounts",
  "Minecraft (Full Access)": "mfa-accounts",
};

const ravealtsProductsSchema = Schema.Struct({ data: productListSchema });

const isRavealtsProduct = Schema.is(
  Schema.Struct({ category: Schema.String, stockCount: Schema.Finite }),
);

// RaveAlts sells NFA accounts as cookies. Other categories, such as DonutSMP
// money, are not accounts.
const RAVEALTS_CATEGORIES: Readonly<Record<string, Category>> = {
  Cookies: "nfa-accounts",
};

const nicealtsStockSchema = Schema.Struct({
  stock: Schema.Record(Schema.String, Schema.Unknown),
});

const isZzxgpProduct = Schema.is(
  Schema.Struct({ name: Schema.String, stock: Schema.Finite }),
);

const LIVE_STOCK_SHOPS = [
  "ravealts",
  "localts",
  "alts-fast",
  "nicealts",
  "zzxgp",
] as const;
type LiveStockShop = (typeof LIVE_STOCK_SHOPS)[number];

/** Whether the shop publishes stock that the site can show. */
export function hasLiveStock(shop: Pick<Shop, "slug">): boolean {
  return LIVE_STOCK_SHOPS.some((slug) => slug === shop.slug);
}

export const getLiveShopDataEffect = Effect.fn("Providers.liveStock")(
  function* (shop: Shop, options?: RequestOptions) {
    const slug = LIVE_STOCK_SHOPS.find((liveSlug) => liveSlug === shop.slug);
    if (!slug) return {};
    // Cache stock at the edge so public page loads cannot hammer the shops.
    const stockByCategory = yield* getCachedValue({
      cacheKey: `${LIVE_STOCK_CACHE_KEY_BASE}/${slug}`,
      load: loadStockByCategory(slug, {
        ...options,
        timeoutMs: options?.timeoutMs ?? LIVE_SHOP_REQUEST_TIMEOUT_MS,
        retries: 0,
      }).pipe(
        Effect.filterOrElse(
          (stock): stock is LiveStockByCategory => stock !== undefined,
          () =>
            Effect.logWarning("Live stock payload had no known categories", {
              shop: slug,
            }).pipe(Effect.as(null)),
        ),
        // Missing live stock remains unknown, rather than implying availability.
        Effect.catch((error) =>
          Effect.logWarning("Live stock lookup failed", {
            shop: slug,
            reason: error.reason,
            status: error.status,
          }).pipe(Effect.as(null)),
        ),
      ),
      // A Worker request cannot await work owned by another request, so
      // pending loads must never be shared across requests.
      pendingLoads: new Map(),
      successTtlSeconds: LIVE_STOCK_CACHE_TTL_SECONDS,
      negativeTtlSeconds: LIVE_STOCK_NEGATIVE_CACHE_TTL_SECONDS,
      schema: liveStockSchema,
    });
    return stockByCategory ? { stockByCategory } : {};
  },
);

function loadStockByCategory(slug: LiveStockShop, options: RequestOptions) {
  if (slug === "alts-fast") {
    return loadAltsmcStockByCategory(options);
  }
  if (slug === "nicealts") {
    return requestJson(
      HttpClientRequest.get(NICEALTS_STOCK_URL, {
        headers: { Accept: "application/json" },
      }),
      nicealtsStockSchema,
      options,
    ).pipe(
      Effect.map((payload) =>
        sumStockByCategory(
          EffectRecord.toEntries(payload.stock).flatMap(([id, stock]) =>
            typeof stock === "number" && Number.isFinite(stock)
              ? [{ category: id, stock }]
              : [],
          ),
          NICEALTS_PRODUCT_CATEGORIES,
        ),
      ),
    );
  }
  if (slug === "zzxgp") {
    return requestJson(
      HttpClientRequest.get(ZZXGP_STOCK_URL, {
        headers: { Accept: "application/json" },
      }),
      productListSchema,
      options,
    ).pipe(Effect.map(parseZzxgpStockByCategory));
  }
  if (slug === "localts") {
    return loadLocaltsStockByCategory(options);
  }
  return requestJson(
    HttpClientRequest.get(RAVEALTS_PRODUCTS_URL, {
      headers: { Accept: "application/json" },
    }),
    ravealtsProductsSchema,
    options,
  ).pipe(
    Effect.map((payload) =>
      sumStockByCategory(
        payload.data
          .filter((product) => isRavealtsProduct(product))
          .map((product) => ({
            category: product.category,
            stock: product.stockCount,
          })),
        RAVEALTS_CATEGORIES,
      ),
    ),
  );
}

/** Reads a provider API key. A missing key leaves that shop's stock unknown. */
const readApiKey = Effect.fn("Providers.readApiKey")(function* (name: string) {
  const apiKey = yield* Config.String(name).pipe(
    Config.withDefault(""),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv(),
    ),
    Effect.orElseSucceed(() => ""),
  );
  if (!apiKey) {
    yield* Effect.logWarning(`Live stock skipped: ${name} is not set`);
  }
  return apiKey;
});

const loadLocaltsStockByCategory = Effect.fn("Providers.localtsStock")(
  function* (options: RequestOptions) {
    // Localts blocks requests without a valid key at its Cloudflare firewall.
    const apiKey = yield* readApiKey("LOCALTS_API_KEY");
    if (!apiKey) return undefined;

    const payload = yield* requestJson(
      HttpClientRequest.get(LOCALTS_PRODUCTS_URL, {
        headers: { Accept: "application/json", "X-API-Key": apiKey },
      }),
      localtsProductsSchema,
      options,
    );
    return sumStockByCategory(
      payload.products.filter((product) => isLocaltsProduct(product)),
      LOCALTS_CATEGORIES,
    );
  },
);

const loadAltsmcStockByCategory = Effect.fn("Providers.altsmcStock")(function* (
  options: RequestOptions,
) {
  // The AltsMC catalog needs a customer API key with the catalog:read scope.
  const apiKey = yield* readApiKey("ALTSMC_API_KEY");
  if (!apiKey) return undefined;

  const payload = yield* requestJson(
    HttpClientRequest.get(ALTSMC_PRODUCTS_URL, {
      headers: { Accept: "application/json", "X-API-Key": apiKey },
    }),
    altsmcProductsSchema,
    options,
  );
  return parseAltsmcStockByCategory(payload);
});

function parseAltsmcStockByCategory(
  payload: typeof altsmcProductsSchema.Type,
): LiveStockByCategory | undefined {
  // The listing is for Java full-access accounts. Products in a cooldown stay
  // listed with stock but cannot be bought, so they do not count.
  const fullAccess = payload.data.products
    .filter((product) => isAltsmcProduct(product))
    .filter(
      (product) =>
        product.traits.delivery_type === "full_access" &&
        product.traits.edition === "java",
    );
  if (fullAccess.length === 0) return undefined;
  return {
    "mfa-accounts": EffectNumber.sumAll(
      fullAccess.map((product) =>
        product.purchasable ? Math.max(0, product.available_quantity) : 0,
      ),
    ),
  };
}

function parseZzxgpStockByCategory(
  payload: typeof productListSchema.Type,
): LiveStockByCategory | undefined {
  const nfaProducts = payload
    .filter((product) => isZzxgpProduct(product))
    .filter((product) => product.name.toLowerCase().includes("nfa"));
  if (nfaProducts.length === 0) return undefined;
  return {
    "nfa-accounts": EffectNumber.sumAll(
      nfaProducts.map((product) => Math.max(0, product.stock)),
    ),
  };
}

/** Sums product stock for the shop categories that are accounts. */
function sumStockByCategory(
  products: readonly { category: string; stock: number }[],
  categories: Readonly<Record<string, Category>>,
): LiveStockByCategory | undefined {
  const stock: LiveStockByCategory = {};
  let hasAccounts = false;
  for (const product of products) {
    const category = categories[product.category];
    if (category === undefined) continue;
    stock[category] = (stock[category] ?? 0) + Math.max(0, product.stock);
    hasAccounts = true;
  }
  return hasAccounts ? stock : undefined;
}

export function getListingOffer(
  shop: Shop,
  category: Category,
  listingPriceValue: number | undefined,
  liveData?: LiveShopData,
): Offer {
  const stockValue = liveData?.stockByCategory?.[category];

  return {
    "@type": "Offer",
    ...(listingPriceValue !== undefined && {
      priceCurrency: "USD",
      price: listingPriceValue.toFixed(2),
    }),
    ...(typeof stockValue === "number" && {
      availability:
        stockValue <= OUT_OF_STOCK_THRESHOLD
          ? "https://schema.org/OutOfStock"
          : "https://schema.org/InStock",
    }),
    ...(typeof stockValue === "number" && {
      inventoryLevel: {
        "@type": "QuantitativeValue",
        value: stockValue,
      },
    }),
    url: `https://soulfiremc.com/get-accounts/${shop.slug}`,
  };
}

export function getShopAggregateOffer(
  shop: Shop,
  liveData?: LiveShopData,
): AggregateOffer | undefined {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- listing keys are categories by the shop data type
  const listingEntries = EffectRecord.toEntries<
    string,
    Shop["listings"][Category]
  >(shop.listings) as [Category, NonNullable<Shop["listings"][Category]>][];
  const listings = listingEntries.flatMap(([category, listing]) =>
    listing.priceValue === undefined
      ? []
      : [{ category, price: listing.priceValue }],
  );
  const prices = listings.map((listing) => listing.price);
  if (!EffectArray.isReadonlyArrayNonEmpty(prices)) {
    return undefined;
  }

  const totalStock = listings.reduce((total, { category }) => {
    const value = liveData?.stockByCategory?.[category];
    return typeof value === "number" ? total + value : total;
  }, 0);
  const knownStockCount = listings.filter(
    ({ category }) => typeof liveData?.stockByCategory?.[category] === "number",
  ).length;

  return {
    "@type": "AggregateOffer",
    priceCurrency: "USD",
    lowPrice: EffectArray.min(prices, EffectNumber.Order).toFixed(2),
    highPrice: EffectArray.max(prices, EffectNumber.Order).toFixed(2),
    offerCount: listings.length,
    ...(totalStock > OUT_OF_STOCK_THRESHOLD
      ? { availability: "https://schema.org/InStock" as const }
      : knownStockCount === listings.length
        ? { availability: "https://schema.org/OutOfStock" as const }
        : {}),
    ...(knownStockCount === listings.length && {
      inventoryLevel: {
        "@type": "QuantitativeValue",
        value: totalStock,
      },
    }),
    url: `https://soulfiremc.com/get-accounts/${shop.slug}`,
  };
}
