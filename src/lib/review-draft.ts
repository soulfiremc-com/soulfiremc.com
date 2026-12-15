import { Option, Result, Schema } from "effect";
import type { ItemType } from "@/lib/review-core";

export type ReviewDraft = { rating: number; body: string };

// Saving keeps any draft. Reading accepts only a complete, valid draft.
const encodeDraft = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));
const reviewDraftJson = Schema.fromJsonString(
  Schema.Struct({
    rating: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 })),
    body: Schema.String,
  }),
);

type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function reviewDraftKey(itemType: ItemType, slug: string) {
  return `review-draft:${itemType}:${slug}`;
}

function sessionDraftStorage(): DraftStorage | null {
  return Result.try(() =>
    typeof window === "undefined" ? null : globalThis.sessionStorage,
  ).pipe(Result.getOrElse(() => null));
}

/** Keep an unsent review while the visitor signs in. */
export function saveReviewDraft(
  itemType: ItemType,
  slug: string,
  draft: ReviewDraft,
  storage = sessionDraftStorage(),
) {
  // A full or blocked storage only loses the draft.
  Result.try(() => {
    const encoded = encodeDraft(draft);
    if (Result.isSuccess(encoded))
      storage?.setItem(reviewDraftKey(itemType, slug), encoded.success);
  });
}

/** Read and remove a saved draft, so it restores only once. */
export function takeReviewDraft(
  itemType: ItemType,
  slug: string,
  storage = sessionDraftStorage(),
): ReviewDraft | null {
  const key = reviewDraftKey(itemType, slug);
  return Result.try(() => {
    const value = storage?.getItem(key);
    storage?.removeItem(key);
    if (!value) return null;
    return Schema.decodeOption(reviewDraftJson)(value).pipe(
      Option.map(({ rating, body }) => ({ rating, body: body.slice(0, 2000) })),
      Option.getOrNull,
    );
  }).pipe(Result.getOrElse(() => null));
}
