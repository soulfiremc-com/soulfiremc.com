"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Number as EffectNumber, Option } from "effect";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useLocale, useT } from "@/lib/i18n-react";
import { getPartnerClickReportServerFn } from "@/lib/outbound-click-actions";
import {
  PARTNER_CLICK_CATEGORIES,
  PARTNER_CLICK_REPORT_DAYS,
  type PartnerClickCategoryFilter,
  type PartnerClickReport,
  type PartnerClickReportDays,
  type PartnerClickRow,
} from "@/lib/partner-click-report";
import { generateN } from "@/lib/utils";

type Translate = ReturnType<typeof useT>;

const CATEGORY_FILTERS: PartnerClickCategoryFilter[] = [
  "all",
  ...PARTNER_CLICK_CATEGORIES,
];

const CATEGORY_LABEL_KEYS = {
  all: "admin.outboundClicks.categoryAll",
  account: "admin.outboundClicks.categoryAccount",
  proxy: "admin.outboundClicks.categoryProxy",
  sponsor: "admin.outboundClicks.categorySponsor",
} as const;

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

function isReportDays(value: unknown): value is PartnerClickReportDays {
  return PARTNER_CLICK_REPORT_DAYS.some((days) => days === value);
}

function isCategoryFilter(value: unknown): value is PartnerClickCategoryFilter {
  return CATEGORY_FILTERS.some((category) => category === value);
}

export default function OutboundClicks() {
  const t = useT();
  const [days, setDays] = useState<PartnerClickReportDays>(30);
  const [category, setCategory] = useState<PartnerClickCategoryFilter>("all");
  const query = useQuery({
    queryKey: ["admin", "outbound-clicks", days, category],
    queryFn: () => getPartnerClickReportServerFn({ data: { days, category } }),
    placeholderData: keepPreviousData,
  });

  if (query.data && !query.data.ok) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("admin.reviews.noAdminAccess")}
      </p>
    );
  }
  const report = query.data?.report;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <ToggleGroup
          aria-label={t("admin.outboundClicks.range")}
          value={[String(days)]}
          onValueChange={([value]) => {
            const next = Number(value);
            if (isReportDays(next)) setDays(next);
          }}
          variant="outline"
          size="sm"
        >
          {PARTNER_CLICK_REPORT_DAYS.map((option) => (
            <ToggleGroupItem key={option} value={String(option)}>
              {t("admin.outboundClicks.rangeDays", { days: option })}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <ToggleGroup
          aria-label={t("admin.outboundClicks.categoryLabel")}
          value={[category]}
          onValueChange={([value]) => {
            if (isCategoryFilter(value)) setCategory(value);
          }}
          variant="outline"
          size="sm"
        >
          {CATEGORY_FILTERS.map((option) => (
            <ToggleGroupItem key={option} value={option}>
              {t(CATEGORY_LABEL_KEYS[option])}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {query.isError ? (
        <p className="text-sm text-destructive">
          {t("admin.outboundClicks.loadFailed")}
        </p>
      ) : null}

      <SummaryCards report={report} t={t} />

      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold">
          {t("admin.outboundClicks.dailyTitle")}
        </h3>
        <DailyChart report={report} t={t} />
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="text-lg font-semibold">
            {t("admin.outboundClicks.partnersTitle")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t("admin.outboundClicks.ctrHelp")}
          </p>
          <ListStatsNotice report={report} t={t} />
        </div>
        <PartnerTable report={report} t={t} />
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold">
          {t("admin.outboundClicks.placementsTitle")}
        </h3>
        <PlacementTable report={report} t={t} />
      </section>
    </div>
  );
}

function SummaryCards({
  report,
  t,
}: {
  report: PartnerClickReport | undefined;
  t: Translate;
}) {
  const locale = useLocale();
  const topPartner = report?.partners.find((partner) => partner.clicks > 0);
  const clickedPartners =
    report?.partners.filter((partner) => partner.clicks > 0).length ?? 0;

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <SummaryCard
        label={t("admin.outboundClicks.clicks")}
        value={report ? report.clicks.toLocaleString(locale) : undefined}
        detail={
          report
            ? t("admin.outboundClicks.previousPeriod", {
                count: report.previousClicks.toLocaleString(locale),
              })
            : undefined
        }
      />
      <SummaryCard
        label={t("admin.outboundClicks.partnersClicked")}
        value={report ? clickedPartners.toLocaleString(locale) : undefined}
        detail={
          report
            ? t("admin.outboundClicks.periodRange", {
                start: report.startDay,
                end: report.endDay,
              })
            : undefined
        }
      />
      <SummaryCard
        label={t("admin.outboundClicks.topPartner")}
        value={report ? (topPartner?.name ?? "-") : undefined}
        detail={
          report && topPartner
            ? t("admin.outboundClicks.shareOfClicks", {
                share: formatPercent(topPartner.share, locale),
              })
            : report
              ? ""
              : undefined
        }
      />
    </div>
  );
}

function SummaryCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string | undefined;
  detail: string | undefined;
}) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle>
          <span className="text-2xl tabular-nums">
            {value ?? <Skeleton className="h-8 w-20" />}
          </span>
        </CardTitle>
        <CardDescription>
          {detail ?? <Skeleton className="h-4 w-32" />}
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

function DailyChart({
  report,
  t,
}: {
  report: PartnerClickReport | undefined;
  t: Translate;
}) {
  if (!report) return <Skeleton className="h-64 w-full" />;
  if (report.clicks === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("admin.outboundClicks.empty")}
      </p>
    );
  }

  const config: ChartConfig = {};
  for (const [index, series] of report.chartSeries.entries()) {
    config[series.key] = {
      label:
        series.key === "other" ? t("admin.outboundClicks.other") : series.name,
      color: CHART_COLORS[index % CHART_COLORS.length] ?? "var(--chart-1)",
    };
  }
  const data = report.daily.map((day) => ({ day: day.day, ...day.series }));

  return (
    <ChartContainer config={config} className="aspect-auto h-64 w-full">
      <BarChart data={data} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tickFormatter={(day: string) => day.slice(5)}
        />
        <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <ChartLegend content={<ChartLegendContent />} />
        {report.chartSeries.map((series) => (
          <Bar
            key={series.key}
            dataKey={series.key}
            stackId="clicks"
            fill={`var(--color-${series.key})`}
          />
        ))}
      </BarChart>
    </ChartContainer>
  );
}

function ListStatsNotice({
  report,
  t,
}: {
  report: PartnerClickReport | undefined;
  t: Translate;
}) {
  if (!report || report.listStatsStatus === "ok") return null;
  return (
    <p className="text-sm text-muted-foreground">
      {report.listStatsStatus === "not_configured"
        ? t("admin.outboundClicks.ctrNotConfigured")
        : t("admin.outboundClicks.ctrUnavailable")}
    </p>
  );
}

function PartnerTable({
  report,
  t,
}: {
  report: PartnerClickReport | undefined;
  t: Translate;
}) {
  const locale = useLocale();
  if (report?.partners.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("admin.outboundClicks.empty")}
      </p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("admin.outboundClicks.partner")}</TableHead>
          <TableHead variant="numeric">
            {t("admin.outboundClicks.clicks")}
          </TableHead>
          <TableHead variant="numeric">
            {t("admin.outboundClicks.share")}
          </TableHead>
          <TableHead variant="numeric">
            {t("admin.outboundClicks.change")}
          </TableHead>
          <TableHead variant="numeric">
            {t("admin.outboundClicks.listViews")}
          </TableHead>
          <TableHead variant="numeric">
            {t("admin.outboundClicks.ctr")}
          </TableHead>
          <TableHead variant="numeric">
            {t("admin.outboundClicks.averagePosition")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {report
          ? report.partners.map((partner) => (
              <TableRow key={partner.partnerId}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    {partner.name}
                    <Badge variant="outline">
                      {t(CATEGORY_LABEL_KEYS[partner.category])}
                    </Badge>
                  </div>
                </TableCell>
                <TableCell variant="numeric">
                  {partner.clicks.toLocaleString(locale)}
                </TableCell>
                <TableCell variant="numeric">
                  {formatPercent(partner.share, locale)}
                </TableCell>
                <TableCell variant="numeric">
                  {formatChange(partner, locale, t)}
                </TableCell>
                <TableCell variant="numeric">
                  {partner.listViews?.toLocaleString(locale) ?? "-"}
                </TableCell>
                <TableCell variant="numeric">
                  {formatCtr(partner, report, locale, t)}
                </TableCell>
                <TableCell variant="numeric">
                  {partner.averagePosition === null
                    ? "-"
                    : partner.averagePosition.toLocaleString(locale, {
                        maximumFractionDigits: 1,
                      })}
                </TableCell>
              </TableRow>
            ))
          : generateN(6).map((rowId) => (
              <TableRow key={rowId}>
                <TableCell>
                  <Skeleton className="h-4 w-32" />
                </TableCell>
                {generateN(6).map((cellId) => (
                  <TableCell key={cellId}>
                    <Skeleton className="ml-auto h-4 w-10" />
                  </TableCell>
                ))}
              </TableRow>
            ))}
      </TableBody>
    </Table>
  );
}

function PlacementTable({
  report,
  t,
}: {
  report: PartnerClickReport | undefined;
  t: Translate;
}) {
  const locale = useLocale();
  if (report?.placements.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("admin.outboundClicks.empty")}
      </p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("admin.outboundClicks.placement")}</TableHead>
          <TableHead variant="numeric">
            {t("admin.outboundClicks.clicks")}
          </TableHead>
          <TableHead variant="numeric">
            {t("admin.outboundClicks.share")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {report
          ? report.placements.map((row) => (
              <TableRow key={row.placement}>
                <TableCell>
                  <code>{row.placement}</code>
                </TableCell>
                <TableCell variant="numeric">
                  {row.clicks.toLocaleString(locale)}
                </TableCell>
                <TableCell variant="numeric">
                  {formatPercent(shareOf(row.clicks, report.clicks), locale)}
                </TableCell>
              </TableRow>
            ))
          : generateN(4).map((rowId) => (
              <TableRow key={rowId}>
                <TableCell>
                  <Skeleton className="h-4 w-40" />
                </TableCell>
                <TableCell>
                  <Skeleton className="ml-auto h-4 w-10" />
                </TableCell>
                <TableCell>
                  <Skeleton className="ml-auto h-4 w-10" />
                </TableCell>
              </TableRow>
            ))}
      </TableBody>
    </Table>
  );
}

function shareOf(part: number, total: number) {
  return Option.getOrElse(EffectNumber.divide(part, total), () => 0);
}

function formatPercent(value: number, locale: string) {
  return value.toLocaleString(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  });
}

function formatChange(partner: PartnerClickRow, locale: string, t: Translate) {
  if (partner.previousClicks === 0) {
    return partner.clicks === 0 ? "-" : t("admin.outboundClicks.new");
  }
  const change =
    (partner.clicks - partner.previousClicks) / partner.previousClicks;
  return change.toLocaleString(locale, {
    style: "percent",
    maximumFractionDigits: 0,
    signDisplay: "exceptZero",
  });
}

function formatCtr(
  partner: PartnerClickRow,
  report: PartnerClickReport,
  locale: string,
  t: Translate,
) {
  if (report.listStatsStatus !== "ok") return "-";
  if (partner.clickThroughRate === null) {
    return partner.listViews === null
      ? "-"
      : t("admin.outboundClicks.ctrNotEnoughData");
  }
  return formatPercent(partner.clickThroughRate, locale);
}
