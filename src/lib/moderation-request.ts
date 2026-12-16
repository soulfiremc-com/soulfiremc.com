import { Effect, Schema } from "effect";
import { TaggedError as TaggedFailure } from "effect/Schema";
import type { ModerateReviewCommentResult } from "./review-workflows";

export class ModerationAccessError extends TaggedFailure<
  ModerationAccessError,
  { readonly brand: unique symbol }
>()("ModerationAccessError", {}) {}
export class ModerationStaleError extends TaggedFailure<
  ModerationStaleError,
  { readonly brand: unique symbol }
>()("ModerationStaleError", {}) {}

class ModerationTransportError extends TaggedFailure<
  ModerationTransportError,
  { readonly brand: unique symbol }
>()("ModerationTransportError", { cause: Schema.Unknown }) {}

export const sendModeration = (
  send: () => Promise<ModerateReviewCommentResult>,
) =>
  Effect.tryPromise({
    try: send,
    catch: (cause) => ModerationTransportError.make({ cause }),
  }).pipe(
    Effect.flatMap((result) =>
      result.ok
        ? Effect.void
        : Effect.fail(
            result.error === "stale"
              ? ModerationStaleError.make()
              : ModerationAccessError.make(),
          ),
    ),
    Effect.withSpan("moderateReviewComment"),
  );
