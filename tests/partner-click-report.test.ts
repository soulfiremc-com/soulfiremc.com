import assert from "node:assert/strict";
import test from "node:test";
import type { OutboundClickDailyCount } from "@/lib/outbound-click-count";
import {
  buildPartnerClickReport,
  getReportWindow,
  type PartnerInfo,
  type PartnerListStats,
} from "@/lib/partner-click-report";
import { defined, fixtureTime } from "./support/defined";

const PARTNERS: Record<string, PartnerInfo> = {
  localts: { name: "Localts", category: "account" },
  ravealts: { name: "Ravealts", category: "account" },
  webshare: { name: "Webshare", category: "proxy" },
  enderdash: { name: "EnderDash", category: "sponsor" },
};

function count(
  partnerId: string,
  day: string,
  clicks: number,
  placement = "get_accounts.card",
): OutboundClickDailyCount {
  return { partnerId, placement, day, clicks };
}

function build(
  counts: OutboundClickDailyCount[],
  options: Partial<Parameters<typeof buildPartnerClickReport>[0]> = {},
) {
  return buildPartnerClickReport({
    counts,
    now: fixtureTime("2026-12-09"),
    days: 7,
    category: "all",
    getPartner: (partnerId) => PARTNERS[partnerId],
    listStats: [],
    listStatsStatus: "ok",
    ...options,
  });
}

function letterPartner(id: string): PartnerInfo {
  return { name: id.toUpperCase(), category: "account" };
}

void test("report window covers the period and the one before it", () => {
  assert.deepEqual(getReportWindow(fixtureTime("2026-12-09T23:59:59Z"), 7), {
    startDay: "2026-12-03",
    previousStartDay: "2026-11-26",
  });
  // Month and year boundaries use UTC days.
  assert.deepEqual(getReportWindow(fixtureTime("2026-01-02"), 7), {
    startDay: "2025-12-27",
    previousStartDay: "2025-12-20",
  });
});

void test("ranks partners by clicks and compares with the previous period", () => {
  const report = build([
    count("localts", "2026-12-09", 6),
    count("localts", "2026-12-03", 2, "get_accounts.discord"),
    count("ravealts", "2026-12-05", 2),
    count("ravealts", "2026-11-28", 5),
    // Before the previous period, so it is ignored.
    count("ravealts", "2026-11-25", 100),
    // Unknown partners have no name or category, so they are left out.
    count("removed-shop", "2026-12-08", 9),
  ]);

  assert.equal(report.clicks, 10);
  assert.equal(report.previousClicks, 5);
  assert.deepEqual(
    report.partners.map((partner) => [
      partner.partnerId,
      partner.clicks,
      partner.previousClicks,
      partner.share,
    ]),
    [
      ["localts", 8, 0, 0.8],
      ["ravealts", 2, 5, 0.2],
    ],
  );
  assert.deepEqual(report.placements, [
    { placement: "get_accounts.card", clicks: 8 },
    { placement: "get_accounts.discord", clicks: 2 },
  ]);
});

void test("filters by partner category", () => {
  const counts = [
    count("localts", "2026-12-09", 3),
    count("webshare", "2026-12-09", 4, "get_proxies.card"),
    count("enderdash", "2026-12-09", 1, "home.sponsor"),
  ];
  const proxies = build(counts, { category: "proxy" });
  assert.equal(proxies.clicks, 4);
  assert.deepEqual(
    proxies.partners.map((partner) => partner.partnerId),
    ["webshare"],
  );
  assert.equal(build(counts, { category: "sponsor" }).clicks, 1);
});

void test("fills every day and groups small partners into other", () => {
  const partners = ["a", "b", "c", "d", "e", "f"];
  const report = build(
    partners.map((id, index) => count(id, "2026-12-08", 10 - index)),
    { getPartner: letterPartner },
  );

  assert.equal(report.daily.length, 7);
  assert.equal(defined(report.daily[0]).day, "2026-12-03");
  assert.equal(defined(report.daily[6]).day, "2026-12-09");
  assert.deepEqual(
    report.chartSeries.map((series) => series.key),
    ["a", "b", "c", "d", "e", "other"],
  );
  assert.deepEqual(defined(report.daily[5]).series, {
    a: 10,
    b: 9,
    c: 8,
    d: 7,
    e: 6,
    other: 5,
  });
  assert.equal(defined(report.daily[0]).series["a"], 0);
});

void test("shows CTR only with enough list views", () => {
  const listStats: PartnerListStats[] = [
    {
      partnerId: "localts",
      listViews: 200,
      listClicks: 30,
      averagePosition: 1.2,
    },
    { partnerId: "ravealts", listViews: 5, listClicks: 2, averagePosition: 3 },
  ];
  const report = build(
    [count("localts", "2026-12-09", 40), count("ravealts", "2026-12-09", 3)],
    { listStats },
  );
  const [localts, ravealts] = report.partners;
  assert.equal(defined(localts).clickThroughRate, 0.15);
  assert.equal(defined(localts).averagePosition, 1.2);
  assert.equal(defined(ravealts).clickThroughRate, null);
  assert.equal(defined(ravealts).listViews, 5);
});
