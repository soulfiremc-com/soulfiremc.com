import { Effect } from "effect";
import { createContext, useContext } from "react";
import { ReviewChallengeError } from "@/lib/review-challenge";

export type ReviewTurnstileContextValue = {
  executeTurnstile: () => Effect.Effect<string, ReviewChallengeError>;
};

const DEFAULT_CONTEXT: ReviewTurnstileContextValue = {
  executeTurnstile: () =>
    Effect.fail(
      ReviewChallengeError.make({
        message: "Cloudflare Turnstile is unavailable.",
      }),
    ),
};

export const ReviewTurnstileContext =
  createContext<ReviewTurnstileContextValue>(DEFAULT_CONTEXT);

export function useReviewTurnstile() {
  return useContext(ReviewTurnstileContext);
}
