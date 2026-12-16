import { createServerFn } from "@tanstack/react-start";
import { getRequestHost } from "@tanstack/react-start/server";
import { type Context, DateTime, Effect, Schema } from "effect";
import type { SecureRandom } from "effect/crypto";
import type { HttpClient } from "effect/http";
import { getShopBySlug } from "@/lib/accounts-data";
import { getProviderBySlug } from "@/lib/proxies-data";
import type { ItemType } from "@/lib/review-core";
import { AuthApi } from "@/lib/auth-api";
import { reviewStore } from "@/lib/review-store";
import { serverEffect } from "@/lib/server-effect";
import {
  deleteReview,
  getPendingComments,
  getReviews,
  moderateReview,
  removeReview,
  ReviewSession,
  ReviewSessionError,
  ReviewStore,
  ReviewVerification,
  submitReview,
  type DeleteReviewResult,
  type GetPendingReviewCommentsResult,
  type GetReviewsResult,
  type ModerateReviewCommentResult,
  type RemoveReviewResult,
  type SubmitReviewResult,
  UnreviewableItemError,
} from "@/lib/review-workflows";
import {
  getExpectedTurnstileHostname,
  getTurnstileRemoteIp,
  REVIEW_TURNSTILE_ACTION,
  validateTurnstileTokenEffect,
} from "@/lib/turnstile";

export type {
  DeleteReviewResult,
  GetPendingReviewCommentsResult,
  GetReviewsResult,
  ModerateReviewCommentResult,
  RemoveReviewResult,
  SubmitReviewResult,
} from "@/lib/review-workflows";

const itemTypeSchema = Schema.Literals(["account", "proxy", "resource"]);

const getReviewsInputSchema = Schema.Struct({
  itemType: itemTypeSchema,
  slugs: Schema.String.check(Schema.isMinLength(1))
    .pipe(Schema.Array, Schema.mutable)
    .check(Schema.isMinLength(1))
    .check(Schema.isMaxLength(100)),
  includeWrittenReviews: Schema.Boolean.pipe(
    Schema.withDecodingDefaultType(Effect.succeed(false)),
  ),
  reviewsPage: Schema.Finite.check(Schema.isInt())
    .check(Schema.isGreaterThanOrEqualTo(1))
    .pipe(Schema.withDecodingDefaultType(Effect.succeed(1))),
});

const submitReviewInputSchema = Schema.Struct({
  itemType: itemTypeSchema,
  itemSlug: Schema.String.check(Schema.isMinLength(1)).check(
    Schema.isMaxLength(100),
  ),
  rating: Schema.Finite.check(Schema.isInt())
    .check(Schema.isGreaterThanOrEqualTo(1))
    .check(Schema.isLessThanOrEqualTo(5)),
  body: Schema.String.check(Schema.isMaxLength(4000)),
  turnstileToken: Schema.NullOr(Schema.String).pipe(
    Schema.withDecodingDefaultType(Effect.succeed(null)),
  ),
  invited: Schema.Boolean.pipe(
    Schema.withDecodingDefaultType(Effect.succeed(false)),
  ),
});

const deleteReviewInputSchema = Schema.Struct({
  itemType: itemTypeSchema,
  itemSlug: Schema.String.check(Schema.isMinLength(1)),
});

const moderateReviewCommentInputSchema = Schema.Struct({
  reviewId: Schema.String.check(Schema.isUUID()),
  commentStatus: Schema.Literals(["approved", "rejected"]),
  body: Schema.String.check(Schema.isMaxLength(2000)),
});

const removeReviewInputSchema = Schema.Struct({
  reviewId: Schema.String.check(Schema.isUUID()),
});

/** Only listed shops and providers accept reviews. */
function isReviewableItem(itemType: ItemType, itemSlug: string) {
  switch (itemType) {
    case "account": {
      return getShopBySlug(itemSlug) !== undefined;
    }
    case "proxy": {
      return getProviderBySlug(itemSlug) !== undefined;
    }
    case "resource": {
      return false;
    }
    default: {
      return itemType satisfies never;
    }
  }
}

function readSessionUser(
  auth: Context.Service.Shape<typeof AuthApi>,
  request: Request,
  disableCookieCache: boolean,
) {
  return auth.getSession({ headers: request.headers, disableCookieCache }).pipe(
    Effect.mapError((cause) =>
      ReviewSessionError.make({ operation: "session", cause }),
    ),
    Effect.uninterruptible,
    Effect.flatMap((session) => {
      if (!session) return Effect.succeed(null);
      // The cookie cache serializes the date as JSON. Fail closed on malformed data.
      return Effect.fromOption(DateTime.make(session.user.createdAt), () =>
        ReviewSessionError.make({
          operation: "session",
          cause: new RangeError("Invalid account creation date"),
        }),
      ).pipe(
        Effect.map((date) => ({
          id: session.user.id,
          role: session.user.role,
          createdAt: DateTime.toDateUtc(date),
        })),
      );
    }),
  );
}

function reviewWorkflow<A, E>(
  program: Effect.Effect<
    A,
    E,
    | ReviewSession
    | ReviewStore
    | HttpClient.HttpClient
    | SecureRandom.SecureRandom
  >,
  request: Request,
) {
  return AuthApi.pipe(
    Effect.flatMap((auth) =>
      program.pipe(
        Effect.provideService(ReviewStore, reviewStore),
        Effect.provideService(ReviewSession, {
          currentUser: readSessionUser(auth, request, false),
          freshUser: readSessionUser(auth, request, true),
        }),
      ),
    ),
  );
}

export const getReviewsServerFn = createServerFn({ method: "GET" })
  .validator(Schema.toStandardSchemaV1(getReviewsInputSchema))
  .handler(
    serverEffect<typeof getReviewsInputSchema.Type, GetReviewsResult>(
      (data, request) => reviewWorkflow(getReviews(data), request),
    ),
  );

export const submitReviewServerFn = createServerFn({ method: "POST" })
  .validator(Schema.toStandardSchemaV1(submitReviewInputSchema))
  .handler(
    serverEffect<typeof submitReviewInputSchema.Type, SubmitReviewResult>(
      Effect.fn("Reviews.submitServerFn")(function* (
        data: typeof submitReviewInputSchema.Type,
        request: Request,
      ) {
        if (!isReviewableItem(data.itemType, data.itemSlug)) {
          return yield* UnreviewableItemError.make({});
        }
        return yield* reviewWorkflow(
          submitReview(data).pipe(
            Effect.provideServiceEffect(
              ReviewVerification,
              Effect.map(
                Effect.context<
                  HttpClient.HttpClient | SecureRandom.SecureRandom
                >(),
                (services) => ({
                  verify: validateTurnstileTokenEffect({
                    token: data.turnstileToken ?? "",
                    remoteIp: getTurnstileRemoteIp(request.headers),
                    expectedAction: REVIEW_TURNSTILE_ACTION,
                    expectedHostname:
                      getExpectedTurnstileHostname(getRequestHost()),
                  }).pipe(Effect.provideContext(services)),
                }),
              ),
            ),
          ),
          request,
        );
      }),
    ),
  );

export const getPendingReviewCommentsServerFn = createServerFn({
  method: "GET",
}).handler(
  serverEffect<undefined, GetPendingReviewCommentsResult>((_data, request) =>
    reviewWorkflow(getPendingComments, request),
  ),
);

export const moderateReviewCommentServerFn = createServerFn({ method: "POST" })
  .validator(Schema.toStandardSchemaV1(moderateReviewCommentInputSchema))
  .handler(
    serverEffect<
      typeof moderateReviewCommentInputSchema.Type,
      ModerateReviewCommentResult
    >((data, request) => reviewWorkflow(moderateReview(data), request)),
  );

export const removeReviewServerFn = createServerFn({ method: "POST" })
  .validator(Schema.toStandardSchemaV1(removeReviewInputSchema))
  .handler(
    serverEffect<typeof removeReviewInputSchema.Type, RemoveReviewResult>(
      (data, request) => reviewWorkflow(removeReview(data), request),
    ),
  );

export const deleteReviewServerFn = createServerFn({ method: "POST" })
  .validator(Schema.toStandardSchemaV1(deleteReviewInputSchema))
  .handler(
    serverEffect<typeof deleteReviewInputSchema.Type, DeleteReviewResult>(
      (data, request) => reviewWorkflow(deleteReview(data), request),
    ),
  );
