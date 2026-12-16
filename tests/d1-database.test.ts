import { Database, database as requestDatabase } from "../src/lib/database";
import { SecureRandom } from "effect/crypto";
import assert from "node:assert/strict";
import { passkey } from "@better-auth/passkey";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth } from "better-auth/minimal";
import { jwt, twoFactor } from "better-auth/plugins";
import { DrizzleQueryError, eq } from "drizzle-orm";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  Context,
  DateTime,
  Effect,
  Layer,
  Record as EffectRecord,
} from "effect";
import { db, dbSchema, reviewDb } from "../src/lib/db";
import { user, verification } from "../src/lib/db/auth-schema";
import {
  createRequestSessions,
  setReviewBookmark,
  type RequestSessions,
} from "../src/lib/db/replication";
import { review } from "../src/lib/db/schema";
import { reviewStore } from "../src/lib/review-store";
import {
  deleteReview,
  getPendingComments,
  getReviews,
  moderateReview,
  removeReview,
  ReviewSession,
  ReviewStore,
  ReviewVerification,
  submitReview,
} from "../src/lib/review-workflows";
import {
  getReviewSummaries,
  getUserReviews,
  getWrittenReviews,
  updateReviewCommentStatus,
} from "../src/lib/reviews";
import { effectDescribe, effectTest } from "./effect-test";
import { inD1Request, localD1 } from "./support/d1";
import { defined } from "./support/defined";
import { rejection } from "./support/effect";
import { randomUuid } from "./support/random";

const runQuery = <A, E>(program: Effect.Effect<A, E, Database>) =>
  program.pipe(Effect.provideService(Database, requestDatabase));

type ReviewUser = { id: string; role: string; createdAt: Date };

/** Runs review workflows as the given signed-in user. */
const asUser =
  (current: ReviewUser) =>
  <A, E>(
    program: Effect.Effect<
      A,
      E,
      ReviewSession | ReviewStore | ReviewVerification
    >,
  ) =>
    program.pipe(
      Effect.provideService(ReviewStore, reviewStore),
      Effect.provideService(ReviewSession, {
        currentUser: Effect.succeed(current),
        freshUser: Effect.succeed(current),
      }),
      Effect.provideService(ReviewVerification, {
        verify: Effect.void,
      }),
    );

const makeAuth = () =>
  betterAuth({
    baseURL: "http://localhost:3000",
    secret: "d1-integration-test-secret-at-least-32-characters",
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: dbSchema,
      transaction: false,
    }),
    advanced: { database: { generateId: "uuid", joins: true } },
    emailAndPassword: { enabled: true },
    plugins: [jwt(), twoFactor(), passkey()],
  });

/** Two migrated local databases and a user signed up in the first one. */
class D1Fixture extends Context.Service<
  D1Fixture,
  {
    readonly binding: D1Database;
    readonly otherBinding: D1Database;
    readonly sessions: RequestSessions;
    readonly auth: ReturnType<typeof makeAuth>;
    readonly email: string;
    readonly password: string;
    readonly userId: string;
  }
>()("soulfiremc.com/tests/d1-database.test/D1Fixture") {}

const fixture = Layer.effect(D1Fixture)(
  Effect.gen(function* () {
    const databases = yield* localD1("d1-test", {
      DB: "test-db",
      OTHER_DB: "other-db",
    });
    const binding = databases("DB");
    const session = binding.withSession("first-primary");
    const sessions = { primary: session, reviews: session };
    const auth = makeAuth();
    const name = yield* randomUuid;
    const email = `${name}@example.com`;
    const password = yield* randomUuid;
    const created = yield* inD1Request(
      sessions,
      Effect.promise(() =>
        auth.api.signUpEmail({ body: { email, password, name: "D1 user" } }),
      ),
    );
    return {
      binding,
      otherBinding: databases("OTHER_DB"),
      sessions,
      auth,
      email,
      password,
      userId: created.user.id,
    };
  }),
).pipe(
  Layer.provide(NodeServices.layer),
  Layer.provideMerge(SecureRandom.layerWebCrypto),
);

/** Signs in with the fixture user and gives the session cookie headers. */
const signIn = Effect.gen(function* () {
  const { auth, email, password } = yield* D1Fixture;
  const signedIn = yield* Effect.promise(() =>
    auth.api.signInEmail({ body: { email, password }, asResponse: true }),
  );
  const cookie = signedIn.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  return { status: signedIn.status, headers: new Headers({ cookie }) };
});

effectDescribe(
  "D1 supports auth, review queries, constraints, and request isolation",
  fixture,
  (it) => {
    it("Effect review workflows persist, moderate, edit, and delete through D1", () =>
      Effect.gen(function* () {
        const { sessions, userId } = yield* D1Fixture;
        // An established account, so its ratings count without a hold.
        const run = asUser({
          id: userId,
          role: "admin",
          createdAt: DateTime.toDateUtc(DateTime.fromEpochSeconds(0)),
        });
        yield* inD1Request(
          sessions,
          Effect.gen(function* () {
            const slug = "workflow-review";
            const input = {
              itemType: "account",
              itemSlug: slug,
              rating: 5,
              body: "Useful service with quick delivery",
              invited: false,
            } as const;
            const submitted = yield* run(submitReview(input));
            assert.deepEqual(submitted, {
              ok: true,
              ratingStatus: "approved",
            });
            let result = yield* run(
              getReviews({
                itemType: "account",
                slugs: [slug],
                includeWrittenReviews: true,
                reviewsPage: 1,
              }),
            );
            assert.equal(defined(result.summaries[slug]).reviewCount, 1);
            assert.equal(
              defined(result.userReviews[slug]).commentStatus,
              "pending",
            );
            // Text waits for moderation, so the list stays empty.
            assert.deepEqual(result.writtenReviews?.entries, []);
            const queue = yield* run(getPendingComments);
            assert.ok(queue.ok);
            const entry = queue.comments.find(
              (comment) => comment.itemSlug === slug,
            );
            assert.ok(entry);
            assert.equal(entry.invited, false);
            const editedModeration = yield* run(
              moderateReview({
                reviewId: entry.id,
                commentStatus: "approved",
                body: "Edited before moderation",
              }),
            );
            assert.deepEqual(editedModeration, { ok: false, error: "stale" });
            const moderation = yield* run(
              moderateReview({
                reviewId: entry.id,
                commentStatus: "approved",
                body: input.body,
              }),
            );
            assert.deepEqual(moderation, { ok: true });
            yield* run(submitReview({ ...input, rating: 4, invited: true }));
            // A later edit without the review link keeps the invited label.
            yield* run(submitReview({ ...input, rating: 4 }));
            // So does an insert that races into the existing row.
            yield* run(
              reviewStore.create({
                userId,
                itemType: "account",
                itemSlug: slug,
                rating: 4,
                body: input.body,
                commentStatus: "approved",
                ratingStatus: "approved",
                invited: false,
              }),
            );
            result = yield* run(
              getReviews({
                itemType: "account",
                slugs: [slug],
                includeWrittenReviews: true,
                reviewsPage: 1,
              }),
            );
            // The author sees their review in its own card, not in the list.
            assert.deepEqual(result.writtenReviews?.entries, []);
            const [published] = yield* runQuery(
              getWrittenReviews("account", slug),
            );
            assert.equal(
              defined(published).body,
              "Useful service with quick delivery",
            );
            assert.equal(defined(result.summaries[slug]).averageRating, 4);
            assert.equal(defined(published).invited, true);
            yield* run(deleteReview(input));
            const remaining = yield* runQuery(
              getReviewSummaries("account", [slug]),
            );
            assert.equal(defined(remaining[slug]).reviewCount, 0);
          }),
        );
      }));

    it("new-account holds, bans, and admin removal control what counts", () =>
      Effect.gen(function* () {
        const { sessions, userId } = yield* D1Fixture;
        const run = asUser({
          id: userId,
          role: "admin",
          createdAt: DateTime.toDateUtc(DateTime.fromEpochSeconds(0)),
        });
        yield* inD1Request(
          sessions,
          Effect.gen(function* () {
            const authorId = "new-author";
            yield* Effect.promise(() =>
              db.insert(user).values({
                id: authorId,
                name: "New author",
                email: `${authorId}@example.com`,
              }),
            );
            const now = yield* DateTime.now;
            const author = {
              id: authorId,
              role: "user",
              createdAt: DateTime.toDateUtc(now),
            };
            const runAuthor = asUser(author);
            const slug = "held-review";
            const counted = runQuery(
              getReviewSummaries("account", [slug]),
            ).pipe(
              Effect.map((summaries) => defined(summaries[slug]).reviewCount),
            );

            const submitted = yield* runAuthor(
              submitReview({
                itemType: "account",
                itemSlug: slug,
                rating: 1,
                body: "Never received my order at all.",
                invited: false,
              }),
            );
            assert.deepEqual(submitted, {
              ok: true,
              ratingStatus: "pending",
            });
            const heldCount = yield* counted;
            assert.equal(heldCount, 0);
            const heldWritten = yield* runQuery(
              getWrittenReviews("account", slug),
            );
            assert.equal(heldWritten.length, 0);
            const authorReviews = yield* runQuery(
              getUserReviews(authorId, "account", [slug]),
            );
            assert.equal(defined(authorReviews[slug]).ratingStatus, "pending");
            const queue = yield* run(getPendingComments);
            assert.ok(queue.ok);
            const queued = queue.comments.find(
              (comment) => comment.itemSlug === slug,
            );
            assert.ok(queued);
            assert.equal(queued.ratingHeld, true);
            assert.equal(queued.body, "Never received my order at all.");
            // A held rating is approved or removed, never only rejected.
            const rejected = yield* run(
              moderateReview({
                reviewId: queued.id,
                commentStatus: "rejected",
                body: queued.body,
              }),
            );
            assert.deepEqual(rejected, { ok: false, error: "stale" });
            const approval = yield* run(
              moderateReview({
                reviewId: queued.id,
                commentStatus: "approved",
                body: queued.body,
              }),
            );
            assert.deepEqual(approval, { ok: true });
            const approvedCount = yield* counted;
            assert.equal(approvedCount, 1);

            yield* Effect.promise(() =>
              db
                .update(user)
                .set({ banned: true })
                .where(eq(user.id, authorId)),
            );
            const bannedCount = yield* counted;
            assert.equal(bannedCount, 0);
            const bannedWritten = yield* runQuery(
              getWrittenReviews("account", slug),
            );
            assert.equal(bannedWritten.length, 0);
            yield* Effect.promise(() =>
              db
                .update(user)
                .set({
                  banExpires: now.pipe(
                    DateTime.add({ minutes: 1 }),
                    DateTime.toDateUtc,
                  ),
                })
                .where(eq(user.id, authorId)),
            );
            const activeBanCount = yield* counted;
            assert.equal(activeBanCount, 0);
            // Better Auth clears an expired ban only at the next sign-in.
            yield* Effect.promise(() =>
              db
                .update(user)
                .set({
                  banExpires: now.pipe(
                    DateTime.subtract({ minutes: 1 }),
                    DateTime.toDateUtc,
                  ),
                })
                .where(eq(user.id, authorId)),
            );
            const expiredBanCount = yield* counted;
            assert.equal(expiredBanCount, 1);

            const removal = yield* run(removeReview({ reviewId: queued.id }));
            assert.deepEqual(removal, { ok: true });
            const removedCount = yield* counted;
            assert.equal(removedCount, 0);
            yield* Effect.promise(() =>
              db.delete(user).where(eq(user.id, authorId)),
            );
          }),
        );
      }));

    it("auth creates and reads dates, booleans, and joined sessions", () =>
      Effect.gen(function* () {
        const { sessions, auth, userId } = yield* D1Fixture;
        yield* inD1Request(
          sessions,
          Effect.gen(function* () {
            const { status, headers } = yield* signIn;
            assert.equal(status, 200);
            const current = yield* Effect.promise(() =>
              auth.api.getSession({ headers }),
            );
            assert.equal(current?.user.id, userId);
            assert.equal(current.user.emailVerified, false);
            assert.ok(current.session.expiresAt instanceof Date);
            yield* Effect.promise(() => auth.api.signOut({ headers }));
            const signedOut = yield* Effect.promise(() =>
              auth.api.getSession({ headers }),
            );
            assert.equal(signedOut, null);
          }),
        );
      }));

    it("JWT keys and two-factor secrets persist through the SQLite adapter", () =>
      Effect.gen(function* () {
        const { sessions, auth, password, userId } = yield* D1Fixture;
        yield* inD1Request(
          sessions,
          Effect.gen(function* () {
            const keys = yield* Effect.promise(() => auth.api.getJwks());
            assert.ok(keys.keys.length > 0);
            const { headers } = yield* signIn;
            const enabled = yield* Effect.promise(() =>
              auth.api.enableTwoFactor({ headers, body: { password } }),
            );
            assert.ok(enabled.method === "totp");
            assert.ok(enabled.backupCodes.length > 0);
            const findFactor = Effect.promise(() =>
              db.query.twoFactor.findFirst({
                where: eq(dbSchema.twoFactor.userId, userId),
              }),
            );
            const factor = yield* findFactor;
            assert.equal(factor?.verified, false);
            assert.equal(factor.failedVerificationCount, 0);
            yield* Effect.promise(() =>
              auth.api.disableTwoFactor({ headers, body: { password } }),
            );
            const removed = yield* findFactor;
            assert.equal(removed, undefined);
          }),
        );
      }));

    it("verification consumption is atomic", () =>
      Effect.gen(function* () {
        const { sessions, auth } = yield* D1Fixture;
        yield* inD1Request(
          sessions,
          Effect.gen(function* () {
            const context = yield* Effect.promise(() => auth.$context);
            const identifier = yield* randomUuid;
            const value = yield* randomUuid;
            const now = yield* DateTime.now;
            yield* Effect.promise(() =>
              context.internalAdapter.createVerificationValue({
                identifier,
                value,
                expiresAt: now.pipe(
                  DateTime.add({ minutes: 1 }),
                  DateTime.toDateUtc,
                ),
              }),
            );
            const consume = Effect.promise(() =>
              context.internalAdapter.consumeVerificationValue(identifier),
            );
            const results = yield* Effect.all([consume, consume], {
              concurrency: "unbounded",
            });
            assert.equal(results.filter(Boolean).length, 1);
            assert.equal(results.find(Boolean)?.value, value);
            const remaining = yield* Effect.promise(() =>
              db.select().from(verification),
            );
            assert.equal(remaining.length, 0);
          }),
        );
      }));

    it("reviews support 100 slugs, moderation, and database constraints", () =>
      Effect.gen(function* () {
        const { sessions, userId } = yield* D1Fixture;
        yield* inD1Request(
          sessions,
          Effect.gen(function* () {
            const slugs = Array.from(
              { length: 100 },
              (_, index) => `bulk-review-${index}`,
            );
            for (const [offset, slug] of slugs.entries()) {
              yield* Effect.promise(() =>
                reviewDb.insert(review).values({
                  userId,
                  itemType: "account",
                  itemSlug: slug,
                  rating: (offset % 5) + 1,
                  body: slug,
                  commentStatus: "pending",
                }),
              );
            }
            const summaries = yield* runQuery(
              getReviewSummaries("account", slugs),
            );
            assert.equal(EffectRecord.keys(summaries).length, 100);
            const last = defined(summaries[defined(slugs[99])]);
            assert.equal(last.reviewCount, 1);
            assert.equal(last.averageRating, 5);
            const userReviews = yield* runQuery(
              getUserReviews(userId, "account", slugs),
            );
            assert.equal(EffectRecord.keys(userReviews).length, 100);
            const firstSlug = defined(slugs[0]);
            const pendingWritten = yield* runQuery(
              getWrittenReviews("account", firstSlug),
            );
            assert.deepEqual(pendingWritten, []);
            const [entry] = yield* Effect.promise(() =>
              reviewDb
                .select({ id: review.id })
                .from(review)
                .where(eq(review.itemSlug, firstSlug)),
            );
            assert.ok(entry);
            const updated = yield* runQuery(
              updateReviewCommentStatus(entry.id, "approved", firstSlug),
            );
            assert.equal(updated, true);
            const approvedWritten = yield* runQuery(
              getWrittenReviews("account", firstSlug),
            );
            const approved = defined(approvedWritten[0]);
            assert.equal(approved.body, firstSlug);
            assert.ok(Number.isFinite(Date.parse(approved.createdAt)));
            yield* Effect.promise(() =>
              assert.rejects(
                reviewDb.insert(review).values({
                  userId,
                  itemType: "account",
                  itemSlug: firstSlug,
                }),
              ),
            );
            yield* Effect.promise(() =>
              assert.rejects(
                reviewDb.insert(review).values({
                  userId,
                  itemType: "account",
                  itemSlug: "rating-above-range",
                  rating: 6,
                }),
              ),
            );
            yield* Effect.promise(() =>
              assert.rejects(
                reviewDb.insert(review).values({
                  userId,
                  itemType: "account",
                  itemSlug: "fractional-rating",
                  rating: 4.5,
                }),
              ),
            );
            yield* Effect.promise(() =>
              db.delete(user).where(eq(user.id, userId)),
            );
            const remaining = yield* runQuery(
              getReviewSummaries("account", slugs),
            );
            assert.equal(defined(remaining[firstSlug]).reviewCount, 0);
          }),
        );
      }));

    it("concurrent requests keep their own D1 binding", () =>
      Effect.gen(function* () {
        const { binding, otherBinding } = yield* D1Fixture;
        yield* Effect.forEach(
          [binding, otherBinding],
          (database, index) =>
            inD1Request(
              createSessions(database),
              Effect.gen(function* () {
                const id = `concurrent-user-${index}`;
                yield* Effect.promise(() =>
                  db
                    .insert(user)
                    .values({ id, name: id, email: `${id}@example.com` }),
                );
                yield* Effect.sleep("5 millis");
                const slug = `concurrent-review-${index}`;
                // Force Effect to resume on its scheduler across concurrent
                // request contexts before resolving the D1 sessions.
                yield* Effect.sleep("5 millis");
                yield* reviewStore.create({
                  userId: id,
                  itemType: "account",
                  itemSlug: slug,
                  rating: 5,
                  body: null,
                  commentStatus: "approved",
                  ratingStatus: "approved",
                  invited: false,
                });
                const entry = yield* reviewStore.find(id, "account", slug);
                assert.ok(entry);
                yield* reviewStore.delete(id, "account", slug);
                const rows = yield* Effect.promise(() =>
                  db.select().from(user),
                );
                assert.deepEqual(
                  rows.map((row) => row.id),
                  [id],
                );
              }),
            ),
          { concurrency: "unbounded" },
        );
      }));

    it("statements prepared outside a request cannot borrow its sessions", () =>
      Effect.gen(function* () {
        const { sessions } = yield* D1Fixture;
        const userId = yield* randomUuid;
        const invalid = db.$client.prepare("SELECT ?").bind(1);
        const read = reviewDb.select().from(user).prepare();
        const write = db.delete(user).where(eq(user.id, userId)).prepare();
        yield* inD1Request(
          sessions,
          Effect.gen(function* () {
            yield* Effect.promise(() =>
              db.insert(user).values({
                id: userId,
                name: "scope",
                email: `${userId}@example.com`,
              }),
            );
            const valid = db.$client
              .prepare("DELETE FROM user WHERE id = ?")
              .bind(userId);
            const batchError = yield* rejection(() =>
              db.$client.batch([valid, invalid]),
            );
            assert.ok(batchError instanceof Error);
            assert.equal(
              batchError.message,
              "Database access requires a Worker request context.",
            );
            const readError = yield* rejection(() => read.all());
            const writeError = yield* rejection(() => write.run());
            for (const error of [readError, writeError]) {
              assert.ok(error instanceof DrizzleQueryError);
              assert.equal(
                error.cause?.message,
                "Database access requires a Worker request context.",
              );
            }
            const rows = yield* Effect.promise(() =>
              db.select().from(user).where(eq(user.id, userId)),
            );
            assert.equal(rows.length, 1);
          }),
        );
      }));

    it("a write request bookmarks auth writes for later review reads", () =>
      Effect.gen(function* () {
        const { binding } = yield* D1Fixture;
        const write = new Request("https://soulfiremc.com/settings", {
          method: "POST",
        });
        const writeSessions = createRequestSessions(binding, write);
        const id = yield* randomUuid;
        yield* inD1Request(
          writeSessions,
          Effect.promise(() =>
            db
              .insert(user)
              .values({ id, name: id, email: `${id}@example.com` }),
          ),
        );
        const response = new Response();
        setReviewBookmark(write, response, writeSessions.reviews);
        assert.match(
          response.headers.get("set-cookie") ?? "",
          /^soulfire-d1-bookmark=/u,
        );
      }));
  },
);

function createSessions(database: D1Database) {
  return {
    primary: database.withSession("first-primary"),
    reviews: database.withSession(),
  };
}

effectTest(
  "review sessions carry write bookmarks without GET responses overwriting them",
  () =>
    Effect.gen(function* () {
      const bookmark = yield* randomUuid;
      const constraints: (string | undefined)[] = [];
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion, typescript/no-unsafe-class-instance-assignment -- test double implements only the members this test uses
      const session = { getBookmark: () => bookmark } as D1DatabaseSession;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion, typescript/no-unsafe-class-instance-assignment -- test double implements only the members this test uses
      const database = {
        withSession: (constraint?: string) => {
          constraints.push(constraint);
          return session;
        },
      } as D1Database;
      const write = new Request("https://soulfiremc.com/reviews", {
        method: "POST",
      });
      createRequestSessions(database, write);
      assert.deepEqual(constraints.splice(0), ["first-primary"]);
      const response = new Response();
      setReviewBookmark(write, response, session);
      const cookie = response.headers.get("set-cookie");
      assert.ok(cookie);
      const read = new Request(write.url, { headers: { cookie } });
      createRequestSessions(database, read);
      assert.deepEqual(constraints.splice(0), ["first-primary", bookmark]);
      const readResponse = new Response();
      setReviewBookmark(read, readResponse, session);
      assert.equal(readResponse.headers.get("set-cookie"), null);
      createRequestSessions(
        database,
        new Request(write.url, {
          headers: { cookie: "soulfire-d1-bookmark=%" },
        }),
      );
      assert.deepEqual(constraints.splice(0), [
        "first-primary",
        "first-unconstrained",
      ]);
    }),
  { layer: SecureRandom.layerWebCrypto },
);
