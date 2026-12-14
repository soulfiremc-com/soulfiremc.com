"use client";

import { useAtomSet } from "@effect/atom-react";
import { useEffect, useEffectEvent } from "react";
import { useT } from "@/lib/i18n-react";
import {
  saveReviewAtom,
  type SaveReviewInput,
} from "@/lib/review-action-atoms";
import type { ItemType } from "@/lib/review-core";
import { type ReviewDraft, takeReviewDraft } from "@/lib/review-draft";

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
 * Send a review and report failures as toasts. `onSaved` runs after the
 * server saved the review.
 */
export function useSaveReview({
  itemType,
  slug,
  invited,
  signedIn,
  upsertReview,
  onSignInRequired,
  onSaved,
}: {
  itemType: ItemType;
  slug: string;
  invited: boolean;
  /** False skips the request and asks the visitor to sign in. */
  signedIn: boolean;
  upsertReview: SaveReviewInput["upsertReview"];
  onSignInRequired: () => void;
  onSaved: (saved: { held: boolean }) => void;
}) {
  const t = useT();
  const save = useAtomSet(saveReviewAtom({ itemType, slug }));
  return (review: ReviewDraft) => {
    save({
      review,
      invited,
      signedIn,
      upsertReview,
      t,
      onSignInRequired,
      onSaved,
    });
  };
}
