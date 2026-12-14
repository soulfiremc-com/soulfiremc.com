import {
  type Mutation,
  mutationOptions,
  type QueryClient,
} from "@tanstack/react-query";
import { Schema, Effect } from "effect";
import { Atom } from "effect/reactivity";
import { websiteRuntime } from "@/lib/atom-runtime";
import type { ReviewChallengeError } from "@/lib/review-challenge";
import type { ItemType } from "@/lib/review-core";
import type {
  deleteReviewServerFn,
  submitReviewServerFn,
} from "@/lib/reviews-actions";

export type ReviewMutationResult = {
  error: "unauthorized" | "verification" | "invalid" | null;
  /** Another request was running, so this one did not reach the server. */
  skipped?: true;
  /** The rating waits for a moderator before it counts. */
  held?: true;
};

export type ReviewMutationVariables = { slug: string } & (
  | { action: "delete" }
  | {
      action: "upsert";
      rating: number;
      body: string;
      invited: boolean;
    }
);

/** Everything one review mutation needs besides its variables. */
export type ReviewMutationContext = {
  queryClient: QueryClient;
  executeTurnstile: () => Effect.Effect<string, ReviewChallengeError>;
  submitReview: (
    options: Parameters<typeof submitReviewServerFn>[0],
  ) => ReturnType<typeof submitReviewServerFn>;
  deleteReview: (
    options: Parameters<typeof deleteReviewServerFn>[0],
  ) => ReturnType<typeof deleteReviewServerFn>;
};

export type ReviewMutationInput = ReviewMutationContext & {
  variables: ReviewMutationVariables;
};

export function reviewMutationKey(itemType: ItemType, viewerId?: string) {
  return ["review-mutation", itemType, viewerId ?? "anonymous"] as const;
}

export function selectReviewMutationSlug(mutation: Mutation) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- review mutations always receive ReviewMutationVariables
  return (mutation.state.variables as ReviewMutationVariables).slug;
}

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class ReviewMutationRequestError extends Schema.TaggedError<
  ReviewMutationRequestError,
  { readonly brand: unique symbol }
>()("ReviewMutationRequestError", {
  operation: Schema.Literals(["submit", "delete", "refresh", "mutate"]),
  cause: Schema.Unknown,
}) {}

function request<A>(
  operation: ReviewMutationRequestError["operation"],
  run: () => PromiseLike<A>,
) {
  return Effect.tryPromise({
    try: run,
    catch: (cause) => ReviewMutationRequestError.make({ operation, cause }),
  });
}

const sendReviewMutation = Effect.fn("reviewMutation")(function* (
  itemType: ItemType,
  {
    variables,
    executeTurnstile,
    submitReview,
    deleteReview,
  }: ReviewMutationInput,
) {
  const data = { itemType, itemSlug: variables.slug };
  if (variables.action === "delete") {
    const result = yield* request("delete", () => deleteReview({ data }));
    return { error: result.ok ? null : result.error };
  }

  const turnstileToken = yield* executeTurnstile();
  const result = yield* request("submit", () =>
    submitReview({
      data: {
        ...data,
        rating: variables.rating,
        body: variables.body,
        invited: variables.invited,
        turnstileToken,
      },
    }),
  );
  if (!result.ok) return { error: result.error };
  return result.ratingStatus === "pending"
    ? ({ error: null, held: true } as const)
    : { error: null };
});

const mutateReview = Effect.fn("mutateReview")(function* (
  itemType: ItemType,
  input: ReviewMutationInput,
) {
  const result: ReviewMutationResult = yield* sendReviewMutation(
    itemType,
    input,
  ).pipe(
    Effect.catchTag("ReviewChallengeError", () =>
      Effect.succeed({ error: "verification" } as const),
    ),
  );
  if (result.error === null) {
    yield* request("refresh", () =>
      input.queryClient.invalidateQueries({
        queryKey: ["reviews", itemType],
      }),
    );
  }
  return result;
});

/**
 * Saves or deletes one review, then refreshes the cached reviews. React Query
 * runs it as the mutation function, so its pending state stays shared. The
 * atoms stay alive, so a save finishes even when the form unmounts.
 */
export const reviewMutationAtom = Atom.family(
  (key: {
    readonly itemType: ItemType;
    readonly viewerId: string | undefined;
  }) =>
    websiteRuntime
      .fn(
        (input: ReviewMutationInput) =>
          mutateReview(key.itemType, input).pipe(
            // Keep the original transport failure at the React Query boundary.
            Effect.catchTag("ReviewMutationRequestError", (error) =>
              Effect.die(error.cause),
            ),
          ),
        { concurrent: true },
      )
      .pipe(Atom.keepAlive),
);

export function reviewMutationOptions({
  itemType,
  viewerId,
  mutate,
}: {
  itemType: ItemType;
  viewerId?: string | undefined;
  /** The promise setter of `reviewMutationAtom` for this item type and viewer. */
  mutate: (variables: ReviewMutationVariables) => Promise<ReviewMutationResult>;
}) {
  const mutationKey = reviewMutationKey(itemType, viewerId);
  return mutationOptions({
    mutationKey,
    // The atom reports one settled result at a time, so run one mutation at a
    // time for each item type and viewer.
    scope: { id: mutationKey.join(":") },
    retry: false,
    // Do not queue a verification challenge to replay when connectivity returns.
    networkMode: "always",
    mutationFn: mutate,
  });
}
