import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import { toast } from "sonner";
import { websiteRuntime } from "@/lib/atom-runtime";
import type { MessageKey, MessageValues } from "@/lib/messages";
import { type ItemType, REVIEW_BODY_MIN_LENGTH } from "@/lib/review-core";
import { type ReviewDraft, saveReviewDraft } from "@/lib/review-draft";
import type {
  ReviewMutationRequestError,
  ReviewMutationResult,
} from "@/lib/review-mutations";

type Translate = (key: MessageKey, values?: MessageValues) => string;

export type ReviewItem = {
  readonly itemType: ItemType;
  readonly slug: string;
};

export type SaveReviewInput = {
  review: ReviewDraft;
  invited: boolean;
  /** False skips the request and asks the visitor to sign in. */
  signedIn: boolean;
  upsertReview: (
    slug: string,
    review: ReviewDraft & { invited: boolean },
  ) => Effect.Effect<ReviewMutationResult, ReviewMutationRequestError>;
  t: Translate;
  onSignInRequired: () => void;
  /** Runs after the server saved the review. */
  onSaved: (saved: { held: boolean }) => void;
};

const saveReview = Effect.fn("saveReview")(function* (
  { itemType, slug }: ReviewItem,
  input: SaveReviewInput,
) {
  const { review, t } = input;
  const requireSignIn = Effect.sync(() => {
    // Keep the text so the visitor can send it after signing in.
    saveReviewDraft(itemType, slug, review);
    input.onSignInRequired();
  });
  if (!input.signedIn) {
    yield* requireSignIn;
    return;
  }

  const result = yield* input
    .upsertReview(slug, { ...review, invited: input.invited })
    .pipe(
      Effect.catch(() =>
        Effect.sync((): ReviewMutationResult => {
          toast.error(t("reviews.errors.saveFailed"), {
            description: t("reviews.errors.connectionDescription"),
          });
          // The toast reported the failure, so stop like a skipped save.
          return { error: null, skipped: true };
        }),
      ),
    );
  if (result.skipped) return;
  switch (result.error) {
    case "unauthorized": {
      yield* requireSignIn;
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
      input.onSaved({ held: result.held === true });
      return;
    }
    default: {
      result.error satisfies never;
    }
  }
});

/**
 * Sends a review and reports failures as toasts. The atom stays alive, so a
 * save finishes even when the form unmounts.
 */
export const saveReviewAtom = Atom.family((item: ReviewItem) =>
  websiteRuntime
    .fn((input: SaveReviewInput) => saveReview(item, input), {
      concurrent: true,
    })
    .pipe(Atom.keepAlive),
);

export type RemoveReviewInput = {
  deleteReview: (
    slug: string,
  ) => Effect.Effect<ReviewMutationResult, ReviewMutationRequestError>;
  t: Translate;
  onSignInRequired: () => void;
  onRemoved: () => void;
};

const removeReview = Effect.fn("removeReview")(function* (
  { slug }: ReviewItem,
  { deleteReview, t, onSignInRequired, onRemoved }: RemoveReviewInput,
) {
  const result = yield* deleteReview(slug).pipe(
    Effect.catch(() =>
      Effect.sync((): ReviewMutationResult => {
        toast.error(t("reviews.errors.removeFailed"), {
          description: t("reviews.errors.connectionDescription"),
        });
        return { error: null, skipped: true };
      }),
    ),
  );
  if (result.skipped) return;
  if (result.error === "unauthorized") {
    onSignInRequired();
    return;
  }
  if (!result.error) {
    onRemoved();
    toast(t("reviews.reviewRemoved"));
  }
});

/** Deletes the visitor's own review. It finishes after the section unmounts. */
export const removeReviewAtom = Atom.family((item: ReviewItem) =>
  websiteRuntime
    .fn((input: RemoveReviewInput) => removeReview(item, input), {
      concurrent: true,
    })
    .pipe(Atom.keepAlive),
);
