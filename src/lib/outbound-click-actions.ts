import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { DateTime, Effect, Schema } from "effect";
import { auth } from "@/lib/auth";
import { hasAdminRole } from "@/lib/auth/roles";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import { SHOPS } from "@/lib/accounts-data";
import { getOutboundClickDailyCounts } from "@/lib/outbound-click-count";
import { SPONSOR_PARTNER_IDS } from "@/lib/outbound-links";
import {
  buildPartnerClickReport,
  getReportWindow,
  PARTNER_CLICK_CATEGORIES,
  PARTNER_CLICK_REPORT_DAYS,
  type PartnerClickReport,
  type PartnerInfo,
} from "@/lib/partner-click-report";
import { getPartnerListStats } from "@/lib/posthog-partner-stats";
import { PROVIDERS as PROXY_PROVIDERS } from "@/lib/proxies-data";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class OutboundClickSessionError extends Schema.TaggedError<
  OutboundClickSessionError,
  { readonly brand: unique symbol }
>()("OutboundClickSessionError", { cause: Schema.Unknown }) {}

export type GetPartnerClickReportResult =
  | { ok: true; report: PartnerClickReport }
  | { ok: false; error: "unauthorized" };

const SPONSOR_NAMES: Record<(typeof SPONSOR_PARTNER_IDS)[number], string> = {
  enderdash: "EnderDash",
};

const PARTNERS = new Map<string, PartnerInfo>([
  ...SHOPS.map((shop): [string, PartnerInfo] => [
    shop.slug,
    { name: shop.name, category: "account" },
  ]),
  ...PROXY_PROVIDERS.map((provider): [string, PartnerInfo] => [
    provider.slug,
    { name: provider.name, category: "proxy" },
  ]),
  ...SPONSOR_PARTNER_IDS.map((id): [string, PartnerInfo] => [
    id,
    { name: SPONSOR_NAMES[id], category: "sponsor" },
  ]),
]);

const reportInputSchema = Schema.Struct({
  days: Schema.Literals(PARTNER_CLICK_REPORT_DAYS),
  category: Schema.Literals(["all", ...PARTNER_CLICK_CATEGORIES]),
});

// The check reads the session from the database, so a removed role takes
// effect at once instead of after the cookie cache expires.
function readIsAdmin(request: Request) {
  return Effect.tryPromise({
    try: () =>
      auth.api.getSession({
        headers: request.headers,
        query: { disableCookieCache: true },
      }),
    catch: (cause) => OutboundClickSessionError.make({ cause }),
  }).pipe(Effect.map((session) => hasAdminRole(session?.user.role)));
}

const getReport = Effect.fn("OutboundClicks.adminReport")(function* (
  request: Request,
  input: typeof reportInputSchema.Type,
) {
  if (!(yield* readIsAdmin(request))) {
    return { ok: false, error: "unauthorized" } as const;
  }
  const now = yield* DateTime.now;
  const endDay = DateTime.formatIsoDateUtc(now);
  const tomorrow = DateTime.formatIsoDateUtc(
    now.pipe(DateTime.add({ days: 1 })),
  );
  const { startDay, previousStartDay } = getReportWindow(endDay, input.days);
  const [counts, listStats] = yield* Effect.all(
    [
      getOutboundClickDailyCounts(previousStartDay),
      getPartnerListStats(startDay, tomorrow),
    ],
    { concurrency: 2 },
  );
  const report = buildPartnerClickReport({
    counts,
    endDay,
    days: input.days,
    category: input.category,
    getPartner: (partnerId) => PARTNERS.get(partnerId),
    listStats: listStats.stats,
    listStatsStatus: listStats.status,
  });
  return { ok: true, report } as const;
});

export const getPartnerClickReportServerFn = createServerFn({
  method: "GET",
})
  .validator(Schema.toStandardSchemaV1(reportInputSchema))
  .handler(({ data }): Promise<GetPartnerClickReportResult> => {
    const request = getRequest();
    return runWebsiteEffect(getReport(request, data), request.signal);
  });
