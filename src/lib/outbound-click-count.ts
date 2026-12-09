import { asc, gte, sql } from "drizzle-orm";
import { DateTime, Effect, Schema } from "effect";
import { SHOPS } from "@/lib/accounts-data";
import { db } from "@/lib/db";
import { outboundClickCount } from "@/lib/db/schema";
import {
  isPartnerLinkPlacement,
  type PartnerLinkPlacement,
  SPONSOR_PARTNER_IDS,
} from "@/lib/outbound-links";
import { PROVIDERS as PROXY_PROVIDERS } from "@/lib/proxies-data";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class OutboundClickStoreError extends Schema.TaggedError<
  OutboundClickStoreError,
  { readonly brand: unique symbol }
>()("OutboundClickStoreError", {
  operation: Schema.Literals(["record", "totals"]),
  cause: Schema.Unknown,
}) {}

const PARTNER_IDS = new Set<string>([
  ...SHOPS.map((shop) => shop.slug),
  ...PROXY_PROVIDERS.map((provider) => provider.slug),
  ...SPONSOR_PARTNER_IDS,
]);

export type OutboundClick = {
  partnerId: string;
  placement: PartnerLinkPlacement;
};

/**
 * Reads a counted click from the ping URL. Only listed partners and known
 * placements count, so the table cannot fill with arbitrary values.
 */
export function parseOutboundClick(
  params: URLSearchParams,
): OutboundClick | null {
  const partnerId = params.get("partner_id");
  const placement = params.get("placement");
  if (partnerId === null || !PARTNER_IDS.has(partnerId)) return null;
  if (placement === null || !isPartnerLinkPlacement(placement)) return null;
  return { partnerId, placement };
}

/** Browsers send pings and beacons for this site only from its own pages. */
export function isSameSiteRequest(headers: Headers): boolean {
  const site = headers.get("Sec-Fetch-Site");
  // Older browsers do not send the header, so its absence still counts.
  return site === null || site === "same-origin";
}

/** The UTC day of a click, as YYYY-MM-DD. */
const utcDay = DateTime.now.pipe(Effect.map(DateTime.formatIsoDateUtc));

/** Adds one click to the partner's daily total for the placement. */
export const recordOutboundClick = Effect.fn("OutboundClicks.record")(
  function* (click: OutboundClick) {
    const day = yield* utcDay;
    yield* Effect.tryPromise({
      try: () =>
        db
          .insert(outboundClickCount)
          .values({ ...click, day, count: 1 })
          .onConflictDoUpdate({
            target: [
              outboundClickCount.partnerId,
              outboundClickCount.placement,
              outboundClickCount.day,
            ],
            set: { count: sql`${outboundClickCount.count} + 1` },
          }),
      catch: (cause) =>
        OutboundClickStoreError.make({ operation: "record", cause }),
      // A started D1 write finishes even if the visitor leaves the page.
    }).pipe(Effect.uninterruptible);
  },
);

export type OutboundClickDailyCount = {
  partnerId: string;
  placement: string;
  /** The UTC day, as YYYY-MM-DD. */
  day: string;
  clicks: number;
};

/** Daily click counts per partner and placement since the given UTC day. */
export const getOutboundClickDailyCounts = Effect.fn(
  "OutboundClicks.dailyCounts",
)(function* (sinceDay: string) {
  return yield* Effect.tryPromise({
    try: (): Promise<OutboundClickDailyCount[]> =>
      db
        .select({
          partnerId: outboundClickCount.partnerId,
          placement: outboundClickCount.placement,
          day: outboundClickCount.day,
          clicks: outboundClickCount.count,
        })
        .from(outboundClickCount)
        .where(gte(outboundClickCount.day, sinceDay))
        .orderBy(
          asc(outboundClickCount.day),
          asc(outboundClickCount.partnerId),
          asc(outboundClickCount.placement),
        ),
    catch: (cause) =>
      OutboundClickStoreError.make({ operation: "totals", cause }),
  });
});
