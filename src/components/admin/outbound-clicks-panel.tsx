"use client";

import { MousePointerClick } from "lucide-react";
import { lazy, Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/lib/i18n-react";

const LazyOutboundClicks = lazy(async () => {
  const { OutboundClicks } = await import("./outbound-clicks");
  return { default: OutboundClicks };
});

export function OutboundClicksTabLabel() {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1">
      <MousePointerClick className="text-muted-foreground" />
      {t("admin.outboundClicks.tab")}
    </span>
  );
}

export function OutboundClicksTab() {
  const t = useT();
  // Keep the heading visible while the table code loads.
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold tracking-tight">
          {t("admin.outboundClicks.title")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t("admin.outboundClicks.description")}
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <LazyOutboundClicks />
      </Suspense>
    </section>
  );
}
