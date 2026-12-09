"use client";

import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocale, useT } from "@/lib/i18n-react";
import { getOutboundClickTotalsServerFn } from "@/lib/outbound-click-actions";
import { generateN } from "@/lib/utils";

export function OutboundClicks() {
  const t = useT();
  const locale = useLocale();
  const totals = useQuery({
    queryKey: ["admin", "outbound-clicks"],
    queryFn: () => getOutboundClickTotalsServerFn(),
  });

  if (totals.isError) {
    return (
      <p className="text-sm text-destructive">
        {t("admin.outboundClicks.loadFailed")}
      </p>
    );
  }
  if (totals.data && !totals.data.ok) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("admin.reviews.noAdminAccess")}
      </p>
    );
  }
  if (totals.data?.totals.length === 0) {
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
          <TableHead>{t("admin.outboundClicks.placement")}</TableHead>
          <TableHead className="text-right">
            {t("admin.outboundClicks.clicks")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {totals.data
          ? totals.data.totals.map((row) => (
              <TableRow key={`${row.partnerId}:${row.placement}`}>
                <TableCell>{row.partnerId}</TableCell>
                <TableCell>{row.placement}</TableCell>
                <TableCell className="text-right">
                  {row.clicks.toLocaleString(locale)}
                </TableCell>
              </TableRow>
            ))
          : generateN(5).map((rowId) => (
              <TableRow key={rowId}>
                <TableCell>
                  <Skeleton className="h-4 w-24" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-40" />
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
