import assert from "node:assert/strict";
import { effectTest } from "./effect-test";
import { defined } from "./support/defined";
import { assertFails } from "./support/effect";
import { DateTime, Effect } from "effect";
import {
  deleteReview,
  getPendingComments,
  getReviews,
  moderateReview,
  NEW_ACCOUNT_HOLD_MS,
  removeReview,
  ReviewSession,
  ReviewSessionError,
  ReviewStore,
  ReviewStoreError,
  ReviewVerification,
  submitReview,
  type ExistingReview,
  type GetReviewsInput,
  type ReviewStoreService,
  type ReviewWrite,
} from "@/lib/review-workflows";
import { TurnstileVerificationError } from "@/lib/turnstile";

// Accounts older than the new-account hold, so their ratings count at once.
const OLD_ACCOUNT = DateTime.toDateUtc(DateTime.fromEpochSeconds(0));

function dependencies({
  store = {},
  user = { id: "user-1", role: "user", createdAt: OLD_ACCOUNT },
  verify = Effect.void,
  currentUser = Effect.succeed(user),
  freshUser = currentUser,
}: {
  store?: Partial<ReviewStoreService>;
  user?: { id: string; role: string; createdAt: Date } | null;
  verify?: Effect.Effect<void, TurnstileVerificationError>;
  currentUser?: Effect.Effect<
    { id: string; role?: string | null; createdAt: Date } | null,
    ReviewSessionError
  >;
  freshUser?: Effect.Effect<
    { id: string; role?: string | null; createdAt: Date } | null,
    ReviewSessionError
  >;
} = {}) {
  const unexpected = Effect.sync(() =>
    assert.fail("Unexpected repository call"),
  );
  const repository: ReviewStoreService = {
    summaries: () => unexpected,
    userReviews: () => unexpected,
    writtenReviews: () => unexpected,
    find: () => unexpected,
    create: () => unexpected,
    update: () => unexpected,
    pendingComments: unexpected,
    moderate: () => unexpected,
    remove: () => unexpected,
    delete: () => unexpected,
    ...store,
  };
  return <A, E>(
    program: Effect.Effect<
      A,
      E,
      ReviewSession | ReviewStore | ReviewVerification
    >,
  ) =>
    program.pipe(
      Effect.provideService(ReviewStore, repository),
      Effect.provideService(ReviewSession, {
        currentUser,
        freshUser,
      }),
      Effect.provideService(ReviewVerification, { verify }),
    );
}

const input = {
  itemType: "account",
  itemSlug: "shop",
  rating: 5,
  body: "  Helpful service and fast delivery  ",
  invited: false,
} as const;
const readInput: GetReviewsInput = {
  itemType: "account",
  slugs: [" shop "],
  includeWrittenReviews: true,
  reviewsPage: 2,
};

effectTest(
  "review writes and moderation require the correct session before accessing storage",
  () =>
    Effect.gen(function* () {
      const anonymous = dependencies({ user: null });
      for (const result of [
        yield* anonymous(submitReview(input)),
        yield* anonymous(deleteReview(input)),
        yield* anonymous(getPendingComments),
        yield* anonymous(
          moderateReview({
            reviewId: "id",
            commentStatus: "approved",
            body: "x",
          }),
        ),
      ]) {
        assert.deepEqual(result, {
          ok: false,
          error: "unauthorized",
        });
      }
      const member = dependencies();
      const pendingResult = yield* member(getPendingComments);
      assert.deepEqual(pendingResult, {
        ok: false,
        error: "unauthorized",
      });
      const moderation = yield* member(
        moderateReview({
          reviewId: "id",
          commentStatus: "rejected",
          body: "x",
        }),
      );
      assert.deepEqual(moderation, { ok: false, error: "unauthorized" });
    }),
);

effectTest(
  "new reviews verify before inserting and normalize comments for moderation",
  () =>
    Effect.gen(function* () {
      const events: string[] = [];
      const written: ReviewWrite[] = [];
      const run = dependencies({
        store: {
          find: () => Effect.succeed<ExistingReview | undefined>(undefined),
          create: (value) =>
            Effect.sync(() => {
              events.push("write");
              written.push(value);
            }),
        },
        verify: Effect.sync(() => {
          events.push("verify");
        }),
      });
      const submitted = { ...input, turnstileToken: "one-use-token" };
      const submitResult = yield* run(submitReview(submitted));
      assert.deepEqual(submitResult, {
        ok: true,
        ratingStatus: "approved",
      });
      assert.deepEqual(events, ["verify", "write"]);
      assert.deepEqual(written[0], {
        ...input,
        userId: "user-1",
        body: "Helpful service and fast delivery",
        commentStatus: "pending",
        ratingStatus: "approved",
      });
      yield* run(submitReview({ ...input, body: "x".repeat(2001) }));
      assert.equal(defined(written[1]).body?.length, 2000);
    }),
);

effectTest(
  "review edits verify again and retain approval only for unchanged approved comments",
  () =>
    Effect.gen(function* () {
      const cases: [ExistingReview, string, string][] = [
        [
          {
            id: "id",
            body: "Helpful service and fast delivery",
            commentStatus: "approved",
            invited: false,
            ratingStatus: "approved",
          },
          input.body,
          "approved",
        ],
        [
          {
            id: "id",
            body: "old",
            commentStatus: "approved",
            invited: false,
            ratingStatus: "approved",
          },
          "Changed text that is long enough",
          "pending",
        ],
        [
          {
            id: "id",
            body: "Helpful service and fast delivery",
            commentStatus: "pending",
            invited: false,
            ratingStatus: "approved",
          },
          input.body,
          "pending",
        ],
        [
          {
            id: "id",
            body: "Helpful service and fast delivery",
            commentStatus: "rejected",
            invited: false,
            ratingStatus: "approved",
          },
          input.body,
          "pending",
        ],
      ];
      for (const [existing, body, commentStatus] of cases) {
        let update: unknown;
        let verified = 0;
        const run = dependencies({
          store: {
            find: () => Effect.succeed(existing),
            update: (id, value) =>
              Effect.sync(() => {
                update = { id, ...value };
              }),
          },
          verify: Effect.sync(() => {
            verified++;
          }),
        });
        const submitResult = yield* run(submitReview({ ...input, body }));
        assert.deepEqual(submitResult, {
          ok: true,
          ratingStatus: "approved",
        });
        assert.equal(verified, 1);
        assert.deepEqual(update, {
          id: "id",
          rating: 5,
          body: body.trim(),
          commentStatus,
          invited: false,
        });
      }
    }),
);

effectTest("reviews from a review link stay invited through later edits", () =>
  Effect.gen(function* () {
    const written: ReviewWrite[] = [];
    const created = dependencies({
      store: {
        find: () => Effect.succeed<ExistingReview | undefined>(undefined),
        create: (value) =>
          Effect.sync(() => {
            written.push(value);
          }),
      },
    });
    yield* created(submitReview({ ...input, invited: true }));
    assert.equal(defined(written[0]).invited, true);

    for (const [existingInvited, submittedInvited] of [
      [true, false],
      [false, true],
      [false, false],
    ] as const) {
      let invited: boolean | undefined;
      const run = dependencies({
        store: {
          find: () =>
            Effect.succeed<ExistingReview>({
              id: "id",
              body: null,
              commentStatus: null,
              invited: existingInvited,
              ratingStatus: "approved",
            }),
          update: (_id, value) =>
            Effect.sync(() => {
              invited = value.invited;
            }),
        },
      });
      yield* run(submitReview({ ...input, invited: submittedInvited }));
      assert.equal(invited, existingInvited || submittedInvited);
    }
  }),
);

effectTest(
  "verification failures keep their public result and database failures are never retried",
  () =>
    Effect.gen(function* () {
      const rejected = dependencies({
        verify: Effect.fail(
          TurnstileVerificationError.make({ errorCodes: ["action-mismatch"] }),
        ),
      });
      const rejection = yield* rejected(submitReview(input));
      assert.deepEqual(rejection, {
        ok: false,
        error: "verification",
        errorCodes: ["action-mismatch"],
      });
      let attempts = 0;
      const failed = dependencies({
        store: {
          find: () => Effect.succeed<ExistingReview | undefined>(undefined),
          create: () =>
            Effect.suspend(() => {
              attempts++;
              return ReviewStoreError.make({
                operation: "create",
                cause: new Error("database unavailable"),
              });
            }),
        },
      });
      yield* assertFails(failed(submitReview(input)), {
        _tag: "ReviewStoreError",
        operation: "create",
      });
      assert.equal(attempts, 1);
    }),
);

effectTest(
  "review reads preserve personal reviews and pagination, and skip personal reads for guests",
  () =>
    Effect.gen(function* () {
      const summaries = { shop: { averageRating: 5, reviewCount: 9 } };
      const userReviews = {
        shop: {
          rating: 5,
          body: null,
          commentStatus: "approved" as const,
          ratingStatus: "approved" as const,
        },
      };
      const page = {
        entries: [],
        page: 2,
        pageSize: 8,
        totalCount: 9,
        totalPages: 2,
        ratingCounts: [0, 0, 1, 3, 5] as [
          number,
          number,
          number,
          number,
          number,
        ],
      };
      const store: Partial<ReviewStoreService> = {
        summaries: (type, slugs) => {
          assert.equal(type, "account");
          assert.deepEqual(slugs, ["shop"]);
          return Effect.succeed(summaries);
        },
        userReviews: (id) => {
          assert.equal(id, "user-1");
          return Effect.succeed(userReviews);
        },
        writtenReviews: (type, slug, count, options) => {
          assert.equal(type, "account");
          assert.equal(slug, "shop");
          assert.equal(count, 9);
          listOptions.push(options);
          return Effect.succeed(page);
        },
      };
      const listOptions: unknown[] = [];
      const memberRead = yield* dependencies({ store })(getReviews(readInput));
      assert.deepEqual(memberRead, {
        summaries,
        userReviews,
        writtenReviews: page,
      });
      const guestRead = yield* dependencies({
        user: null,
        store: {
          ...store,
          userReviews: () => assert.fail("Guest personal read"),
        },
      })(getReviews(readInput));
      assert.deepEqual(guestRead, {
        summaries,
        userReviews: {},
        writtenReviews: page,
      });
      // The viewer's own review stays out of the list.
      assert.deepEqual(listOptions, [
        { page: 2, pageSize: 8, excludeUserId: "user-1" },
        { page: 2, pageSize: 8 },
      ]);
      const blankRead = yield* dependencies()(
        getReviews({ ...readInput, slugs: ["  "] }),
      );
      assert.deepEqual(blankRead, { summaries: {}, userReviews: {} });
    }),
);

effectTest(
  "review reads fall back for operational failures while defects still surface",
  () =>
    Effect.gen(function* () {
      const run = dependencies({
        store: {
          summaries: () =>
            Effect.fail(
              ReviewStoreError.make({
                operation: "summaries",
                cause: new Error("offline"),
              }),
            ),
          userReviews: () => Effect.succeed({}),
        },
      });
      const pageRead = yield* run(getReviews(readInput));
      assert.deepEqual(pageRead, {
        summaries: { shop: { averageRating: null, reviewCount: 0 } },
        userReviews: {},
        writtenReviews: {
          entries: [],
          ratingCounts: [0, 0, 0, 0, 0],
          page: 2,
          pageSize: 8,
          totalCount: 0,
          totalPages: 0,
        },
        unavailable: true,
      });
      const broken = dependencies({
        store: {
          summaries: () =>
            Effect.sync(() => decodeURIComponent("%")).pipe(Effect.as({})),
          userReviews: () => Effect.succeed({}),
        },
      });
      yield* assertFails(
        broken(getReviews(readInput)),
        (failure) => failure instanceof URIError,
      );
      yield* assertFails(
        dependencies({
          currentUser: Effect.fail(
            ReviewSessionError.make({ operation: "session", cause: "offline" }),
          ),
        })(deleteReview(input)),
        { _tag: "ReviewSessionError" },
      );
    }),
);

effectTest(
  "moderation checks admin roles and deletion scopes the write to the signed-in user",
  () =>
    Effect.gen(function* () {
      const writes: unknown[] = [];
      const run = dependencies({
        user: { id: "admin-1", role: "user, ADMIN ", createdAt: OLD_ACCOUNT },
        store: {
          pendingComments: Effect.succeed([]),
          moderate: (id, status, body) =>
            Effect.sync(() => {
              writes.push({ id, status, body });
              return true;
            }),
          delete: (userId, itemType, itemSlug) =>
            Effect.sync(() => {
              writes.push({ userId, itemType, itemSlug });
            }),
        },
      });
      const pendingResult = yield* run(getPendingComments);
      assert.deepEqual(pendingResult, {
        ok: true,
        comments: [],
      });
      const rejectResult = yield* run(
        moderateReview({
          reviewId: "review-id",
          commentStatus: "rejected",
          body: "Seen text",
        }),
      );
      assert.deepEqual(rejectResult, { ok: true });
      const deleteResult = yield* run(deleteReview(input));
      assert.deepEqual(deleteResult, { ok: true });
      assert.deepEqual(writes, [
        { id: "review-id", status: "rejected", body: "Seen text" },
        { userId: "admin-1", itemType: "account", itemSlug: "shop" },
      ]);
    }),
);

effectTest(
  "admin checks use the uncached session and stale moderation is reported",
  () =>
    Effect.gen(function* () {
      const demoted = dependencies({
        currentUser: Effect.succeed({
          id: "admin-1",
          role: "admin",
          createdAt: OLD_ACCOUNT,
        }),
        freshUser: Effect.succeed({
          id: "admin-1",
          role: "user",
          createdAt: OLD_ACCOUNT,
        }),
      });
      const demotedResult = yield* demoted(getPendingComments);
      assert.deepEqual(demotedResult, {
        ok: false,
        error: "unauthorized",
      });
      const stale = dependencies({
        user: { id: "admin-1", role: "admin", createdAt: OLD_ACCOUNT },
        store: { moderate: () => Effect.succeed(false) },
      });
      const staleResult = yield* stale(
        moderateReview({
          reviewId: "review-id",
          commentStatus: "approved",
          body: "Old text",
        }),
      );
      assert.deepEqual(staleResult, { ok: false, error: "stale" });
    }),
);

effectTest("review submissions verify before reading or writing storage", () =>
  Effect.gen(function* () {
    const run = dependencies({
      verify: Effect.fail(
        TurnstileVerificationError.make({
          errorCodes: ["timeout-or-duplicate"],
        }),
      ),
    });
    const submitResult = yield* run(submitReview(input));
    assert.deepEqual(submitResult, {
      ok: false,
      error: "verification",
      errorCodes: ["timeout-or-duplicate"],
    });
  }),
);

effectTest(
  "every review needs text before it reaches verification or storage",
  () =>
    Effect.gen(function* () {
      const run = dependencies({
        verify: Effect.sync(() => assert.fail("Verified")),
      });
      for (const body of ["", "   ", "Too short", ` ${"x".repeat(19)} `]) {
        const submitResult = yield* run(submitReview({ ...input, body }));
        assert.deepEqual(submitResult, {
          ok: false,
          error: "invalid",
        });
      }
    }),
);

effectTest(
  "cut comments are stored as trimmed text that moderation can match",
  () =>
    Effect.gen(function* () {
      const written: ReviewWrite[] = [];
      const run = dependencies({
        store: {
          find: () => Effect.succeed<ExistingReview | undefined>(undefined),
          create: (value) =>
            Effect.sync(() => {
              written.push(value);
            }),
        },
      });
      yield* run(
        submitReview({
          ...input,
          body: `${"x".repeat(1999)}\n${"y".repeat(10)}`,
        }),
      );
      const body = defined(defined(written[0]).body);
      assert.equal(body, "x".repeat(1999));
      assert.equal(body, body.trim());
    }),
);

effectTest(
  "ratings from new accounts wait for a moderator and edits keep the hold",
  () =>
    Effect.gen(function* () {
      const now = yield* DateTime.now;
      const written: ReviewWrite[] = [];
      const submitAs = (ageMs: number) =>
        dependencies({
          user: {
            id: "user-1",
            role: "user",
            createdAt: now.pipe(
              DateTime.subtract({ milliseconds: ageMs }),
              DateTime.toDateUtc,
            ),
          },
          store: {
            find: () => Effect.succeed<ExistingReview | undefined>(undefined),
            create: (value) =>
              Effect.sync(() => {
                written.push(value);
              }),
          },
        })(submitReview(input));
      const heldResult = yield* submitAs(60 * 60 * 1000);
      assert.deepEqual(heldResult, {
        ok: true,
        ratingStatus: "pending",
      });
      assert.equal(defined(written[0]).ratingStatus, "pending");
      const approvedResult = yield* submitAs(NEW_ACCOUNT_HOLD_MS + 60_000);
      assert.deepEqual(approvedResult, {
        ok: true,
        ratingStatus: "approved",
      });
      assert.equal(defined(written[1]).ratingStatus, "approved");

      // A held review stays held after the account ages, so waiting out the hold
      // and editing does not move the average. Edits never write the status.
      let update: Record<string, unknown> | undefined;
      const edit = dependencies({
        store: {
          find: () =>
            Effect.succeed<ExistingReview>({
              id: "id",
              body: null,
              commentStatus: null,
              invited: false,
              ratingStatus: "pending",
            }),
          update: (_id, value) =>
            Effect.sync(() => {
              update = value;
            }),
        },
      });
      const editResult = yield* edit(submitReview({ ...input, rating: 1 }));
      assert.deepEqual(editResult, {
        ok: true,
        ratingStatus: "pending",
      });
      assert.equal(update !== undefined && "ratingStatus" in update, false);
    }),
);

effectTest("only admins remove other users' reviews", () =>
  Effect.gen(function* () {
    const member = dependencies();
    const memberRemoval = yield* member(
      removeReview({ reviewId: "review-id" }),
    );
    assert.deepEqual(memberRemoval, {
      ok: false,
      error: "unauthorized",
    });
    const removed: string[] = [];
    const admin = dependencies({
      user: { id: "admin-1", role: "admin", createdAt: OLD_ACCOUNT },
      store: {
        remove: (id) =>
          Effect.sync(() => {
            removed.push(id);
          }),
      },
    });
    const adminRemoval = yield* admin(removeReview({ reviewId: "review-id" }));
    assert.deepEqual(adminRemoval, {
      ok: true,
    });
    assert.deepEqual(removed, ["review-id"]);
  }),
);
