import { type RefObject, useEffect, useRef } from "react";
import type { PartnerListCategory } from "@/lib/analytics-events";
import { captureAnalyticsEvent } from "@/lib/integrations/posthog";

/**
 * Reports `partner_list_viewed` once per page visit, when the list first
 * becomes visible. The IDs are the cards in display order at that moment.
 */
export function usePartnerListViewed(
  listRef: RefObject<HTMLElement | null>,
  {
    category,
    placement,
    partnerIds,
  }: {
    category: PartnerListCategory;
    placement: string;
    partnerIds: string[];
  },
) {
  // Filters change the list after the observer starts, so read the latest.
  const latestIds = useRef(partnerIds);
  useEffect(() => {
    latestIds.current = partnerIds;
  });

  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      const ids = latestIds.current;
      captureAnalyticsEvent("partner_list_viewed", {
        category,
        placement,
        partner_ids: ids,
        partner_count: ids.length,
      });
    });
    observer.observe(list);
    return () => {
      observer.disconnect();
    };
  }, [listRef, category, placement]);
}
