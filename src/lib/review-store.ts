import { and, eq, sql } from "drizzle-orm";
import { type Context, Effect } from "effect";
import { type Database, database, query, queryReviews } from "@/lib/database";
import { review } from "@/lib/db/schema";
import { provideReviewDatabase } from "@/lib/review-database";
import type { ReviewStoreService } from "@/lib/review-workflows";
import {
  getPaginatedWrittenReviews,
  getPendingReviewComments,
  getReviewSummaries,
  getUserReviews,
  removeReviewById,
  updateReviewCommentStatus,
} from "@/lib/reviews";

// Resolve Drizzle queries only when the effect runs, within the Worker's D1
// request context. Keep primary reads and review-session writes as before.
export function makeReviewStore(
  service: Context.Service.Shape<typeof Database>,
): ReviewStoreService {
  const provide = provideReviewDatabase(service);
  return {
    summaries: (itemType, slugs) =>
      provide(getReviewSummaries(itemType, slugs)),
    userReviews: (userId, itemType, slugs) =>
      provide(getUserReviews(userId, itemType, slugs)),
    writtenReviews: (itemType, slug, totalCount, options) =>
      provide(getPaginatedWrittenReviews(itemType, slug, totalCount, options)),
    find: (userId, itemType, slug) =>
      provide(
        query("find", (db) =>
          db
            .select({
              id: review.id,
              body: review.body,
              commentStatus: review.commentStatus,
              ratingStatus: review.ratingStatus,
              invited: review.invited,
            })
            .from(review)
            .where(
              and(
                eq(review.userId, userId),
                eq(review.itemType, itemType),
                eq(review.itemSlug, slug),
              ),
            )
            .limit(1),
        ),
      ).pipe(Effect.map((rows) => rows[0])),
    // Two first submissions can race past `find`, so the insert updates the
    // existing row instead of failing on the unique index.
    create: (input) =>
      provide(
        queryReviews("create", (db) =>
          db
            .insert(review)
            .values(input)
            .onConflictDoUpdate({
              target: [review.userId, review.itemType, review.itemSlug],
              set: {
                rating: input.rating,
                body: input.body,
                commentStatus: input.commentStatus,
                invited: sql`max(${review.invited}, excluded.invited)`,
              },
            }),
        ),
      ).pipe(Effect.asVoid),
    update: (id, input) =>
      provide(
        queryReviews("update", (db) =>
          db.update(review).set(input).where(eq(review.id, id)),
        ),
      ).pipe(Effect.asVoid),
    pendingComments: provide(getPendingReviewComments()),
    moderate: (id, status, body) =>
      provide(updateReviewCommentStatus(id, status, body)),
    remove: (id) => provide(removeReviewById(id)),
    delete: (userId, itemType, slug) =>
      provide(
        queryReviews("delete", (db) =>
          db
            .delete(review)
            .where(
              and(
                eq(review.userId, userId),
                eq(review.itemType, itemType),
                eq(review.itemSlug, slug),
              ),
            ),
        ),
      ).pipe(Effect.asVoid),
  };
}

export const reviewStore = makeReviewStore(database);
