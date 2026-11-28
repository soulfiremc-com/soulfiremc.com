"use client";

import { useT, useLocale } from "@/lib/i18n-react";

import { useHydrated, useLocation, useSearch } from "@tanstack/react-router";
import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Link2,
  MailOpen,
  MessageSquareText,
  PenLine,
  RotateCw,
  Star,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AdminRemoveReviewButton } from "@/components/admin-remove-review-button";
import { ProviderInfoPopover } from "@/components/provider-info-popover";
import { ReviewComposer } from "@/components/review-composer";
import { ReviewRemoveDialog } from "@/components/review-remove-dialog";
import { ReviewTurnstileProvider } from "@/components/review-turnstile-provider";
import { SignInRequiredCredenza } from "@/components/sign-in-required-credenza";
import { CustomTimeAgo } from "@/components/time-ago";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
} from "@/components/ui/pagination";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { emptyWrittenReviews, useReviews } from "@/hooks/use-reviews";
import { useSession } from "@/lib/auth-hooks";
import type { MessageKey } from "@/lib/messages";
import {
  emptyReviewSummary,
  type ItemType,
  REVIEW_BODY_MIN_LENGTH,
  type PublicReviewRecord,
  type RatingCounts,
  type ReviewSummary,
  type UserReviewRecord,
} from "@/lib/review-core";
import {
  type ReviewDraft,
  saveReviewDraft,
  takeReviewDraft,
} from "@/lib/review-draft";
import { getReviewLinkUrl } from "@/lib/review-links";
import type { ReviewMutationResult } from "@/lib/review-mutations";
import { cn, generateN } from "@/lib/utils";
import { ReviewStars } from "./review-stars";

const REVIEWS_SECTION_ID = "reviews";

function initial(name: string) {
  return name.trim().charAt(0).toUpperCase() || "?";
}

function CopyReviewLinkButton({ slug }: { slug: string }) {
  const t = useT();
  const [copied, handleCopy] = useCopyButton(() =>
    navigator.clipboard.writeText(getReviewLinkUrl(slug)),
  );

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
        {copied ? (
          <Check data-icon="inline-start" className="text-success" />
        ) : (
          <Link2 data-icon="inline-start" />
        )}
        {t("reviews.invite.copyLink")}
      </Button>
      <span className="sr-only" aria-live="polite">
        {copied ? t("reviews.invite.linkCopied") : ""}
      </span>
    </>
  );
}

function InvitedBadge() {
  const t = useT();
  return (
    <ProviderInfoPopover
      trigger={
        <Badge variant="outline" className="cursor-help">
          <MailOpen />
          {t("reviews.invite.label")}
        </Badge>
      }
    >
      <p className="text-muted-foreground">
        {t("reviews.invite.labelDescription")}
      </p>
    </ProviderInfoPopover>
  );
}

function ReviewPageLink({
  children,
  href,
  label,
  onNavigate,
}: {
  children: ReactNode;
  href: string | undefined;
  label: string;
  onNavigate: () => void;
}) {
  if (!href) {
    return (
      <Button type="button" variant="ghost" aria-label={label} disabled>
        {children}
      </Button>
    );
  }

  return (
    <PaginationLink
      size="default"
      aria-label={label}
      href={href}
      onClick={(event) => {
        // Let modified clicks open the page URL in a new tab or window.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        event.preventDefault();
        onNavigate();
      }}
    >
      {children}
    </PaginationLink>
  );
}

function RatingBreakdown({ counts }: { counts: RatingCounts }) {
  const t = useT();
  const locale = useLocale();
  const total = counts.reduce((sum, count) => sum + count, 0);
  return (
    <ul className="flex flex-col gap-1.5">
      {[5, 4, 3, 2, 1].map((stars) => {
        const count = counts[stars - 1] ?? 0;
        const share = total === 0 ? 0 : (count / total) * 100;
        return (
          <li
            key={stars}
            className="flex items-center gap-2 text-sm text-muted-foreground"
            aria-label={t("reviews.breakdown.row", {
              stars,
              count: count.toLocaleString(locale),
            })}
          >
            <span className="flex w-6 shrink-0 items-center gap-0.5 tabular-nums">
              {stars}
              <Star className="size-3 fill-current text-rating" />
            </span>
            <span
              className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
              aria-hidden
            >
              <span
                className="block h-full w-(--share) rounded-full bg-rating"
                style={{ "--share": `${share}%` }}
              />
            </span>
            <span className="w-8 shrink-0 text-right tabular-nums" aria-hidden>
              {count.toLocaleString(locale)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ReviewSummaryCard({
  summary,
  ratingCounts,
  loading,
  failed,
  retrying,
  onRetry,
  action,
  slug,
}: {
  summary: ReviewSummary;
  ratingCounts: RatingCounts;
  loading: boolean;
  failed: boolean;
  retrying: boolean;
  onRetry: () => void;
  action: ReactNode;
  slug: string;
}) {
  const t = useT();
  const locale = useLocale();

  return (
    <Card className="lg:sticky lg:top-20">
      <CardContent className="flex flex-col gap-5">
        {loading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-12 w-20" />
            <Skeleton className="h-5 w-28" />
            <div className="flex flex-col gap-2">
              {generateN(5).map((skeletonId) => (
                <Skeleton key={skeletonId} className="h-3 w-full" />
              ))}
            </div>
          </div>
        ) : failed ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
              <div className="flex flex-col gap-1">
                <p className="font-semibold">
                  {t("reviews.errors.loadFailed")}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("reviews.errors.connectionDescription")}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={onRetry}
              disabled={retrying}
            >
              <RotateCw data-icon="inline-start" />
              {t("errors.tryAgain")}
            </Button>
          </div>
        ) : summary.averageRating === null ? (
          <div className="flex flex-col gap-1">
            <p className="text-lg font-semibold">{t("reviews.noRatingsYet")}</p>
            <p className="text-sm text-muted-foreground">
              {t("reviews.noRatingsDescription")}
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-end gap-3">
              <span className="text-5xl font-bold tracking-tight tabular-nums">
                {summary.averageRating.toLocaleString(locale, {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                })}
              </span>
              <div className="flex flex-col gap-1 pb-1">
                <ReviewStars value={summary.averageRating} size="lg" />
                <p className="text-sm text-muted-foreground">
                  {t("reviews.totalRatings", {
                    count: summary.reviewCount.toLocaleString(locale),
                  })}
                </p>
              </div>
            </div>
            <RatingBreakdown counts={ratingCounts} />
          </>
        )}
        {action}
        <Separator />
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm font-medium">{t("reviews.shopOwner.title")}</p>
          <p className="text-sm text-muted-foreground">
            {t("reviews.shopOwner.description")}
          </p>
          <CopyReviewLinkButton slug={slug} />
        </div>
      </CardContent>
    </Card>
  );
}

const ownStatus = {
  held: {
    label: "reviews.own.held.label",
    description: "reviews.own.held.description",
    variant: "secondary",
  },
  pending: {
    label: "reviews.own.pending.label",
    description: "reviews.own.pending.description",
    variant: "secondary",
  },
  rejected: {
    label: "reviews.own.rejected.label",
    description: "reviews.own.rejected.description",
    variant: "destructive",
  },
  published: {
    label: "reviews.own.published.label",
    description: null,
    variant: "outline",
  },
} as const satisfies Record<
  string,
  {
    label: MessageKey;
    description: MessageKey | null;
    variant: "secondary" | "destructive" | "outline";
  }
>;

function getOwnStatus(review: UserReviewRecord) {
  if (review.ratingStatus === "pending") return ownStatus.held;
  if (review.body && review.commentStatus === "rejected") {
    return ownStatus.rejected;
  }
  if (review.body && review.commentStatus === "pending") {
    return ownStatus.pending;
  }
  return ownStatus.published;
}

function OwnReviewCard({
  review,
  pending,
  onEdit,
  onRemove,
}: {
  review: UserReviewRecord;
  pending: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const status = getOwnStatus(review);
  return (
    <Card className="border-primary/40">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{t("reviews.yourReview")}</CardTitle>
          <Badge variant={status.variant}>{t(status.label)}</Badge>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ReviewStars value={review.rating} size="md" />
        {review.body ? (
          <p className="text-sm/6 wrap-break-word whitespace-pre-line">
            {review.body}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground italic">
            {t("reviews.own.noText")}
          </p>
        )}
        {status.description ? (
          <p className="text-sm text-muted-foreground">
            {t(status.description)}
          </p>
        ) : null}
      </CardContent>
      <CardFooter className="gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onEdit}
          disabled={pending}
        >
          <PenLine data-icon="inline-start" />
          {t("reviews.editReview")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onRemove}
          disabled={pending}
        >
          <Trash2 data-icon="inline-start" />
          {t("reviews.removeReview")}
        </Button>
      </CardFooter>
    </Card>
  );
}

function ReviewEntry({ entry }: { entry: PublicReviewRecord }) {
  const t = useT();
  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar size="lg">
              {entry.authorImage ? (
                <AvatarImage src={entry.authorImage} alt={entry.authorName} />
              ) : null}
              <AvatarFallback>{initial(entry.authorName)}</AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 flex-col gap-1">
              <p className="truncate font-medium">{entry.authorName}</p>
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <ReviewStars value={entry.rating} size="sm" />
                <span aria-hidden>·</span>
                <CustomTimeAgo date={entry.createdAt} />
                {entry.invited ? <InvitedBadge /> : null}
              </div>
            </div>
          </div>
          <AdminRemoveReviewButton reviewId={entry.id} />
        </div>
        {entry.body ? (
          <p className="text-sm/6 wrap-break-word whitespace-pre-line">
            {entry.body}
          </p>
        ) : entry.commentStatus === "pending" ? (
          <p className="text-sm text-muted-foreground italic">
            {t("reviews.reviewPending")}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function ItemReviewsSection({
  itemType,
  itemName,
  onReviewPageChange,
  reviewPage,
  slug,
}: {
  itemType: ItemType;
  itemName: string;
  onReviewPageChange: (page: number) => void;
  reviewPage: number;
  slug: string;
}) {
  return (
    <ReviewTurnstileProvider>
      {/* Reset form state when the page switches to another item. */}
      <ItemReviewsSectionContent
        key={`${itemType}:${slug}`}
        itemType={itemType}
        itemName={itemName}
        onReviewPageChange={onReviewPageChange}
        reviewPage={reviewPage}
        slug={slug}
      />
    </ReviewTurnstileProvider>
  );
}

function ItemReviewsSectionContent({
  itemType,
  itemName,
  onReviewPageChange,
  reviewPage,
  slug,
}: {
  itemType: ItemType;
  itemName: string;
  onReviewPageChange: (page: number) => void;
  reviewPage: number;
  slug: string;
}) {
  const t = useT();
  const locale = useLocale();
  const reviewSlugs = useMemo(() => [slug], [slug]);
  const { data: session, isPending: sessionPending } = useSession();
  const {
    summaries,
    userReviews,
    writtenReviews,
    loading,
    refreshing,
    failed,
    retrying,
    retryReviews,
    pendingBySlug,
    upsertReview,
    deleteReview,
  } = useReviews(itemType, reviewSlugs, {
    includeWrittenReviews: true,
    writtenReviewsPage: reviewPage,
  });

  const summary = summaries[slug] ?? emptyReviewSummary();
  const currentReview = userReviews[slug];
  const reviewPageData =
    writtenReviews[slug] ?? emptyWrittenReviews(reviewPage);
  const visibleReviews = reviewPageData.entries;
  const pending = pendingBySlug[slug] ?? false;

  const [showSignInPrompt, setShowSignInPrompt] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  // A draft saved before sign-in replaces the stored review in the composer.
  const [draft, setDraft] = useState<ReviewDraft | null>(null);
  const location = useLocation();
  // Prerendered pages render without the search, so read it after hydration.
  const hydrated = useHydrated();
  const inviteParam = useSearch({
    strict: false,
    select: (search) => search.invite === true,
  });
  const invited = hydrated && inviteParam;
  const reviewPageHref = (page: number) => {
    const search = new URLSearchParams(location.searchStr);
    if (page > 1) {
      search.set("reviewsPage", String(page));
    } else {
      search.delete("reviewsPage");
    }
    const query = search.toString();
    // A real URL keeps pagination working before hydration and in new tabs.
    return `${location.pathname}${query ? `?${query}` : ""}#${REVIEWS_SECTION_ID}`;
  };
  const changeReviewPage = (page: number) => {
    if (!loading && !refreshing) {
      onReviewPageChange(page);
    }
  };

  useEffect(() => {
    // Consume the draft only after mount. Cancel if React replays the effect
    // or the visitor navigates away before the first frame.
    const frame = requestAnimationFrame(() => {
      const restored = takeReviewDraft(itemType, slug);
      if (restored) {
        setDraft(restored);
        // The visitor signed in to send this draft, so continue where they
        // left off.
        setComposerOpen(true);
      }
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [itemType, slug]);

  const hasPreviousPage = reviewPageData.page > 1;
  const hasNextPage = reviewPageData.page < reviewPageData.totalPages;
  const visibleRangeStart =
    reviewPageData.totalCount === 0
      ? 0
      : (reviewPageData.page - 1) * reviewPageData.pageSize + 1;
  const visibleRangeEnd =
    reviewPageData.totalCount === 0
      ? 0
      : visibleRangeStart + visibleReviews.length - 1;

  const openComposer = () => {
    if (sessionPending) return;
    if (!session?.user) {
      setShowSignInPrompt(true);
      return;
    }
    setComposerOpen(true);
  };

  const saveReview = async (review: ReviewDraft) => {
    let result: ReviewMutationResult;
    try {
      result = await upsertReview(slug, { ...review, invited });
    } catch {
      toast.error(t("reviews.errors.saveFailed"), {
        description: t("reviews.errors.connectionDescription"),
      });
      return;
    }
    if (result.skipped) return;
    switch (result.error) {
      case "unauthorized": {
        saveReviewDraft(itemType, slug, review);
        setComposerOpen(false);
        setShowSignInPrompt(true);
        return;
      }
      case "verification": {
        toast.error(t("reviews.verificationFailed"), {
          description: t("reviews.errors.reviewVerification"),
        });
        return;
      }
      case "invalid": {
        toast.error(t("reviews.errors.saveFailed"), {
          description: t("reviews.composer.bodyHint", {
            min: REVIEW_BODY_MIN_LENGTH,
          }),
        });
        return;
      }
      case null: {
        break;
      }
      default: {
        result.error satisfies never;
        return;
      }
    }
    setDraft(null);
    setComposerOpen(false);
    toast.success(
      t(currentReview ? "reviews.reviewUpdated" : "reviews.reviewSaved"),
      {
        description: t(
          result.held
            ? "reviews.own.held.description"
            : "reviews.savedDescription",
        ),
      },
    );
  };

  const removeReview = async () => {
    let result: ReviewMutationResult;
    try {
      result = await deleteReview(slug);
    } catch {
      toast.error(t("reviews.errors.removeFailed"), {
        description: t("reviews.errors.connectionDescription"),
      });
      return;
    }
    if (result.skipped) return;
    if (result.error === "unauthorized") {
      setShowSignInPrompt(true);
      return;
    }
    if (!result.error) {
      setDraft(null);
      toast(t("reviews.reviewRemoved"));
    }
  };

  const writeButton = (
    <Button
      type="button"
      size="lg"
      className="w-full"
      onClick={openComposer}
      disabled={loading || failed || pending}
    >
      <PenLine data-icon="inline-start" />
      {t(currentReview ? "reviews.editReview" : "reviews.writeReview")}
    </Button>
  );

  return (
    <>
      <section
        className="flex scroll-mt-20 flex-col gap-6"
        id={REVIEWS_SECTION_ID}
      >
        <h2 className="text-2xl font-semibold">
          {t("reviews.ratingsReviews")}
        </h2>

        <div className="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
          <ReviewSummaryCard
            summary={summary}
            ratingCounts={reviewPageData.ratingCounts}
            loading={loading}
            failed={failed}
            retrying={retrying}
            onRetry={retryReviews}
            action={writeButton}
            slug={slug}
          />

          <div className="flex min-w-0 flex-col gap-4">
            {invited && !currentReview ? (
              <Alert>
                <MailOpen />
                <AlertTitle>
                  {t("reviews.invite.bannerTitle", { name: itemName })}
                </AlertTitle>
                <AlertDescription>
                  {t("reviews.invite.bannerDescription")}
                </AlertDescription>
              </Alert>
            ) : null}

            {currentReview ? (
              <OwnReviewCard
                review={currentReview}
                pending={pending || refreshing}
                onEdit={openComposer}
                onRemove={() => {
                  setConfirmRemove(true);
                }}
              />
            ) : null}

            {loading ? (
              generateN(3).map((skeletonId) => (
                <Card key={skeletonId}>
                  <CardContent className="flex flex-col gap-3">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-10 rounded-full" />
                      <div className="flex flex-col gap-2">
                        <Skeleton className="h-4 w-32" />
                        <Skeleton className="h-4 w-44" />
                      </div>
                    </div>
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-3/4" />
                  </CardContent>
                </Card>
              ))
            ) : failed ? null : reviewPageData.totalCount === 0 ? (
              currentReview ? null : (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <MessageSquareText />
                    </EmptyMedia>
                    <EmptyTitle>{t("reviews.empty.title")}</EmptyTitle>
                    <EmptyDescription>
                      {t("reviews.empty.description", { name: itemName })}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )
            ) : (
              <>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-muted-foreground">
                    {t("reviews.showingReviewsOf", {
                      start: visibleRangeStart.toLocaleString(locale),
                      end: visibleRangeEnd.toLocaleString(locale),
                      count: reviewPageData.totalCount.toLocaleString(locale),
                    })}
                  </p>
                  {reviewPageData.totalPages > 1 ? (
                    <Pagination
                      aria-label={t("reviews.reviewPages")}
                      className="mx-0 w-auto justify-start sm:justify-end"
                    >
                      <PaginationContent>
                        <PaginationItem>
                          <ReviewPageLink
                            label={t("reviews.previousPage")}
                            href={
                              hasPreviousPage && !refreshing
                                ? reviewPageHref(reviewPageData.page - 1)
                                : undefined
                            }
                            onNavigate={() => {
                              changeReviewPage(reviewPageData.page - 1);
                            }}
                          >
                            <ChevronLeft />
                            <span className="hidden sm:block">
                              {t("common.previous")}
                            </span>
                          </ReviewPageLink>
                        </PaginationItem>
                        <PaginationItem>
                          <span
                            aria-current="page"
                            className="flex h-9 min-w-24 items-center justify-center px-2 text-sm text-muted-foreground tabular-nums"
                          >
                            {t("reviews.pageOf", {
                              page: reviewPageData.page,
                              pages: reviewPageData.totalPages,
                            })}
                          </span>
                        </PaginationItem>
                        <PaginationItem>
                          <ReviewPageLink
                            label={t("reviews.nextPage")}
                            href={
                              hasNextPage && !refreshing
                                ? reviewPageHref(reviewPageData.page + 1)
                                : undefined
                            }
                            onNavigate={() => {
                              changeReviewPage(reviewPageData.page + 1);
                            }}
                          >
                            <span className="hidden sm:block">
                              {t("common.next")}
                            </span>
                            <ChevronRight />
                          </ReviewPageLink>
                        </PaginationItem>
                      </PaginationContent>
                    </Pagination>
                  ) : null}
                </div>
                <div
                  aria-busy={refreshing}
                  className={cn(
                    "flex flex-col gap-4 transition-opacity",
                    refreshing && "opacity-60",
                  )}
                >
                  {visibleReviews.map((entry) => (
                    <ReviewEntry key={entry.id} entry={entry} />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </section>
      <ReviewComposer
        open={composerOpen}
        onOpenChange={setComposerOpen}
        itemName={itemName}
        initial={{
          rating: draft?.rating ?? currentReview?.rating ?? null,
          body: draft?.body ?? currentReview?.body ?? "",
        }}
        editing={currentReview !== undefined}
        invited={invited}
        pending={pending}
        onSubmit={(review) => void saveReview(review)}
      />
      <ReviewRemoveDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        onConfirm={() => void removeReview()}
      />
      <SignInRequiredCredenza
        open={showSignInPrompt}
        onOpenChange={setShowSignInPrompt}
        title={t("reviews.signInToLeaveAReview")}
        description={t("reviews.youNeedToBeSignedInToRateAnd")}
        returnHash={REVIEWS_SECTION_ID}
      />
    </>
  );
}
