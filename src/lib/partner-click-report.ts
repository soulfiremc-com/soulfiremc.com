import { DateTime, Number as EffectNumber, Option } from "effect";
import type { OutboundClickDailyCount } from "@/lib/outbound-click-count";

export const PARTNER_CLICK_REPORT_DAYS = [7, 30, 90] as const;
export type PartnerClickReportDays = (typeof PARTNER_CLICK_REPORT_DAYS)[number];

export const PARTNER_CLICK_CATEGORIES = [
  "account",
  "proxy",
  "sponsor",
] as const;
export type PartnerClickCategory = (typeof PARTNER_CLICK_CATEGORIES)[number];
export type PartnerClickCategoryFilter = PartnerClickCategory | "all";

/** Partners shown as their own series in the daily chart. */
export const PARTNER_CLICK_CHART_SERIES = 5;

/** Below this many list views, a click-through rate is mostly noise. */
export const MIN_CTR_LIST_VIEWS = 20;

export type PartnerInfo = { name: string; category: PartnerClickCategory };

/** List views and list clicks for one partner, from PostHog. */
export type PartnerListStats = {
  partnerId: string;
  /** Sessions that saw a list containing the partner. */
  listViews: number;
  /** Sessions that clicked the partner's card in a list. */
  listClicks: number;
  /** The average 1-based card position in the lists those sessions saw. */
  averagePosition: number | null;
};

export type PartnerListStatsStatus = "ok" | "not_configured" | "unavailable";

export type PartnerClickRow = {
  partnerId: string;
  name: string;
  category: PartnerClickCategory;
  clicks: number;
  previousClicks: number;
  /** The partner's part of all clicks in the period, from 0 to 1. */
  share: number;
  listViews: number | null;
  averagePosition: number | null;
  /** Null when PostHog has too few list views for this partner. */
  clickThroughRate: number | null;
};

export type PartnerClickDay = {
  day: string;
  /** Clicks per series key: a partner ID, or `other`. */
  series: Record<string, number>;
};

export type PartnerClickReport = {
  days: PartnerClickReportDays;
  category: PartnerClickCategoryFilter;
  startDay: string;
  endDay: string;
  clicks: number;
  previousClicks: number;
  partners: PartnerClickRow[];
  chartSeries: { key: string; name: string }[];
  daily: PartnerClickDay[];
  placements: { placement: string; clicks: number }[];
  listStatsStatus: PartnerListStatsStatus;
};

function shiftDay(day: DateTime.Utc, offset: number): string {
  return day.pipe(DateTime.add({ days: offset }), DateTime.formatIsoDateUtc);
}

/** The first UTC day of the current and the previous period. */
export function getReportWindow(
  now: DateTime.Utc,
  days: PartnerClickReportDays,
) {
  return {
    startDay: shiftDay(now, 1 - days),
    previousStartDay: shiftDay(now, 1 - 2 * days),
  };
}

function addTo(map: Map<string, number>, key: string, value: number) {
  map.set(key, (map.get(key) ?? 0) + value);
}

/**
 * Builds the admin report from daily click counts that cover the current and
 * the previous period. Counts for unknown partners are left out, because
 * their names and categories are not known.
 */
export function buildPartnerClickReport({
  counts,
  now,
  days,
  category,
  getPartner,
  listStats,
  listStatsStatus,
}: {
  counts: readonly OutboundClickDailyCount[];
  now: DateTime.Utc;
  days: PartnerClickReportDays;
  category: PartnerClickCategoryFilter;
  getPartner: (partnerId: string) => PartnerInfo | undefined;
  listStats: readonly PartnerListStats[];
  listStatsStatus: PartnerListStatsStatus;
}): PartnerClickReport {
  const endDay = DateTime.formatIsoDateUtc(now);
  const { startDay, previousStartDay } = getReportWindow(now, days);
  const current = new Map<string, number>();
  const previous = new Map<string, number>();
  const placements = new Map<string, number>();
  const byDay = new Map<string, Map<string, number>>();

  for (const count of counts) {
    if (count.day > endDay || count.day < previousStartDay) continue;
    const partner = getPartner(count.partnerId);
    if (!partner) continue;
    if (category !== "all" && partner.category !== category) continue;
    if (count.day < startDay) {
      addTo(previous, count.partnerId, count.clicks);
      continue;
    }
    addTo(current, count.partnerId, count.clicks);
    addTo(placements, count.placement, count.clicks);
    const dayCounts = byDay.get(count.day) ?? new Map<string, number>();
    addTo(dayCounts, count.partnerId, count.clicks);
    byDay.set(count.day, dayCounts);
  }

  const clicks = sum(current.values());
  const statsById = new Map(listStats.map((stats) => [stats.partnerId, stats]));
  const partnerIds = new Set([...current.keys(), ...previous.keys()]);
  const partners = [...partnerIds]
    .flatMap((partnerId): PartnerClickRow[] => {
      const partner = getPartner(partnerId);
      if (!partner) return [];
      const partnerClicks = current.get(partnerId) ?? 0;
      const stats = statsById.get(partnerId);
      return [
        {
          partnerId,
          name: partner.name,
          category: partner.category,
          clicks: partnerClicks,
          previousClicks: previous.get(partnerId) ?? 0,
          share: Option.getOrElse(
            EffectNumber.divide(partnerClicks, clicks),
            () => 0,
          ),
          listViews: stats?.listViews ?? null,
          averagePosition: stats?.averagePosition ?? null,
          clickThroughRate:
            stats && stats.listViews >= MIN_CTR_LIST_VIEWS
              ? stats.listClicks / stats.listViews
              : null,
        },
      ];
    })
    .toSorted(
      (a, b) =>
        b.clicks - a.clicks ||
        b.previousClicks - a.previousClicks ||
        a.name.localeCompare(b.name),
    );

  const seriesPartners = partners
    .filter((partner) => partner.clicks > 0)
    .slice(0, PARTNER_CLICK_CHART_SERIES);
  const seriesIds = new Set(seriesPartners.map((partner) => partner.partnerId));
  const hasOther = partners.some(
    (partner) => partner.clicks > 0 && !seriesIds.has(partner.partnerId),
  );
  const chartSeries = [
    ...seriesPartners.map((partner) => ({
      key: partner.partnerId,
      name: partner.name,
    })),
    ...(hasOther ? [{ key: "other", name: "other" }] : []),
  ];

  const daily: PartnerClickDay[] = [];
  for (let index = 0; index < days; index++) {
    const day = shiftDay(now, index + 1 - days);
    const series: Record<string, number> = {};
    for (const entry of chartSeries) series[entry.key] = 0;
    for (const [partnerId, value] of byDay.get(day) ?? []) {
      const key = seriesIds.has(partnerId) ? partnerId : "other";
      series[key] = (series[key] ?? 0) + value;
    }
    daily.push({ day, series });
  }

  return {
    days,
    category,
    startDay,
    endDay,
    clicks,
    previousClicks: sum(previous.values()),
    partners,
    chartSeries,
    daily,
    placements: [...placements]
      .map(([placement, placementClicks]) => ({
        placement,
        clicks: placementClicks,
      }))
      .toSorted(
        (a, b) => b.clicks - a.clicks || a.placement.localeCompare(b.placement),
      ),
    listStatsStatus,
  };
}

function sum(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}
