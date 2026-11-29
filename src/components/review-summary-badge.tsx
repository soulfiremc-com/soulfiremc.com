import { useT, useLocale } from "@/lib/i18n-react";
import { MessageSquareText, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ratingCountKey } from "@/lib/rating-count";
import type { ReviewSummary, ReviewSummaryStatus } from "@/lib/review-core";
import { cn } from "@/lib/utils";
import { ReviewStars } from "./review-stars";

export function ReviewSummaryBadge({
  summary,
  className,
  status = "ready",
  href,
}: {
  summary: ReviewSummary;
  className?: string;
  /** Link the rating to the reviews on the page. */
  href?: string;
  /** Loading and failed requests must not read as an item without ratings. */
  status?: ReviewSummaryStatus;
}) {
  const t = useT();
  const locale = useLocale();
  if (status === "loading") {
    return (
      <Skeleton className={cn("h-8.5 w-32", className)}>
        <span className="sr-only">{t("reviews.loadingRatings")}</span>
      </Skeleton>
    );
  }

  if (status === "unavailable") {
    return (
      <Badge
        variant="outline"
        className={cn(
          "h-auto gap-2 border-dashed px-3 py-1.5 text-sm text-muted-foreground",
          className,
        )}
      >
        <TriangleAlert className="size-3.5" />
        {t("reviews.ratingsUnavailable")}
      </Badge>
    );
  }

  if (summary.reviewCount === 0 || summary.averageRating === null) {
    return (
      <Badge
        variant="outline"
        className={cn(
          "h-auto gap-2 border-dashed px-3 py-1.5 text-sm text-muted-foreground",
          className,
        )}
      >
        <MessageSquareText className="size-3.5" />
        {t("reviews.noRatingsYet")}
      </Badge>
    );
  }

  const reviewCount = summary.reviewCount.toLocaleString(locale);
  const averageRating = summary.averageRating.toLocaleString(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const ratingsLabel = t(ratingCountKey(locale, summary.reviewCount), {
    count: reviewCount,
  });
  return (
    <Badge
      render={
        href ? (
          <a
            href={href}
            aria-label={`${t("reviews.outOf5Stars", { rating: averageRating })}, ${ratingsLabel}`}
          />
        ) : undefined
      }
      variant="outline"
      className={cn(
        "h-auto gap-2 bg-background/80 px-3 py-1.5 text-sm shadow-sm",
        className,
      )}
    >
      <ReviewStars value={summary.averageRating} size="md" />
      <span className="font-semibold tabular-nums">{averageRating}</span>
      {/* "(12)" needs no plural form. Screen readers get the full label. */}
      <span className="text-muted-foreground tabular-nums" aria-hidden="true">
        ({reviewCount})
      </span>
      <span className="sr-only">{ratingsLabel}</span>
    </Badge>
  );
}
