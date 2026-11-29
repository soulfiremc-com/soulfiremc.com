"use client";

import { useEffect, useEffectEvent } from "react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n-react";
import { type ItemType, REVIEW_BODY_MIN_LENGTH } from "@/lib/review-core";
import {
  type ReviewDraft,
  saveReviewDraft,
  takeReviewDraft,
} from "@/lib/review-draft";
import type { ReviewMutationResult } from "@/lib/review-mutations";

/** Hand back a draft that was saved before the visitor signed in. */
export function useRestoredReviewDraft(
  itemType: ItemType,
  slug: string,
  onRestore: (draft: ReviewDraft) => void,
) {
  const restore = useEffectEvent(onRestore);
  useEffect(() => {
    // Consume the draft only after mount. Cancel if React replays the effect
    // or the visitor navigates away before the first frame.
    const frame = requestAnimationFrame(() => {
      const draft = takeReviewDraft(itemType, slug);
      if (draft) restore(draft);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [itemType, slug]);
}

/**
 * Send a review and report failures as toasts. Resolves to the saved result,
 * or `null` when nothing was saved.
 */
export function useSaveReview({
  itemType,
  slug,
  invited,
  signedIn,
  upsertReview,
  onSignInRequired,
}: {
  itemType: ItemType;
  slug: string;
  invited: boolean;
  /** False skips the request and asks the visitor to sign in. */
  signedIn: boolean;
  upsertReview: (
    slug: string,
    review: ReviewDraft & { invited: boolean },
  ) => Promise<ReviewMutationResult>;
  onSignInRequired: () => void;
}) {
  const t = useT();
  const requireSignIn = (review: ReviewDraft) => {
    // Keep the text so the visitor can send it after signing in.
    saveReviewDraft(itemType, slug, review);
    onSignInRequired();
  };
  return async (review: ReviewDraft): Promise<{ held: boolean } | null> => {
    if (!signedIn) {
      requireSignIn(review);
      return null;
    }
    let result: ReviewMutationResult;
    try {
      result = await upsertReview(slug, { ...review, invited });
    } catch {
      toast.error(t("reviews.errors.saveFailed"), {
        description: t("reviews.errors.connectionDescription"),
      });
      return null;
    }
    if (result.skipped) return null;
    switch (result.error) {
      case "unauthorized": {
        requireSignIn(review);
        return null;
      }
      case "verification": {
        toast.error(t("reviews.verificationFailed"), {
          description: t("reviews.errors.reviewVerification"),
        });
        return null;
      }
      case "invalid": {
        toast.error(t("reviews.errors.saveFailed"), {
          description: t("reviews.composer.bodyHint", {
            min: REVIEW_BODY_MIN_LENGTH,
          }),
        });
        return null;
      }
      case null: {
        return { held: result.held === true };
      }
      default: {
        result.error satisfies never;
        return null;
      }
    }
  };
}
