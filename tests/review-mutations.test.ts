import assert from "node:assert/strict";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { Deferred, Effect } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { ReviewChallengeError } from "@/lib/review-challenge";
import {
  type ReviewMutationContext,
  reviewMutationAtom,
  reviewMutationKey,
  reviewMutationOptions,
  selectReviewMutationSlug,
} from "@/lib/review-mutations";
import { failTestPromise, effectTest, runTestPromise } from "./effect-test";
import { assertFails } from "./support/effect";

/** Waits for a mutation and checks its result. */
const assertResult = (mutation: () => Promise<unknown>, expected: unknown) =>
  Effect.promise(mutation).pipe(
    Effect.tap((result) =>
      Effect.sync(() => {
        assert.deepEqual(result, expected);
      }),
    ),
  );

const savedReview = { ok: true, ratingStatus: "approved" } as const;

function setup(overrides: Partial<ReviewMutationContext> = {}) {
  const queryClient = new QueryClient();
  const context: ReviewMutationContext = {
    queryClient,
    executeTurnstile: () => Effect.succeed("token"),
    submitReview: () => Promise.resolve(savedReview),
    deleteReview: () => Promise.resolve({ ok: true }),
    ...overrides,
  };
  const registry = AtomRegistry.make();
  const atom = reviewMutationAtom({ itemType: "account", viewerId: "viewer" });
  registry.mount(atom);
  const options = reviewMutationOptions({
    itemType: "account",
    viewerId: "viewer",
    // Matches `useAtomSet(atom, { mode: "promise" })`.
    mutate: (variables) =>
      runTestPromise(
        Effect.sync(() => {
          registry.set(atom, { ...context, variables });
        }).pipe(
          Effect.andThen(
            AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true }),
          ),
        ),
      ),
  });
  return { queryClient, observer: new MutationObserver(queryClient, options) };
}

effectTest(
  "pending mutations remain shared through verification and cache refresh",
  () =>
    Effect.gen(function* () {
      const verification = yield* Deferred.make<string>();
      const refresh = yield* Deferred.make<undefined>();
      const refreshStarted = yield* Deferred.make<undefined>();
      const { queryClient, observer } = setup({
        executeTurnstile: () => Deferred.await(verification),
        submitReview: ({ data }) => {
          assert.equal(data.turnstileToken, "verified");
          return Promise.resolve(savedReview);
        },
      });
      queryClient.invalidateQueries = (filters) => {
        assert.deepEqual(filters?.queryKey, ["reviews", "account"]);
        return refreshStarted.pipe(
          Deferred.succeed(undefined),
          Effect.andThen(Deferred.await(refresh)),
          runTestPromise,
        );
      };
      const filters = {
        mutationKey: reviewMutationKey("account", "viewer"),
        exact: true,
        predicate: (mutation: Parameters<typeof selectReviewMutationSlug>[0]) =>
          selectReviewMutationSlug(mutation) === "shop",
      };
      const pending = observer.mutate({
        action: "upsert",
        slug: "shop",
        rating: 5,
        body: "",
        invited: false,
      });
      assert.equal(queryClient.isMutating(filters), 1);
      assert.equal(
        queryClient.isMutating({
          mutationKey: reviewMutationKey("proxy", "viewer"),
        }),
        0,
      );
      assert.equal(
        queryClient.isMutating({
          mutationKey: reviewMutationKey("account", "other"),
        }),
        0,
      );
      yield* Deferred.succeed(verification, "verified");
      yield* Deferred.await(refreshStarted);
      assert.equal(queryClient.isMutating(filters), 1);
      yield* Deferred.succeed(refresh, undefined);
      yield* assertResult(() => pending, { error: null });
      assert.equal(queryClient.isMutating(filters), 0);
      queryClient.clear();
    }),
);

effectTest(
  "verification failures skip submission and invalidation and release pending state",
  () =>
    Effect.gen(function* () {
      const { queryClient, observer } = setup({
        executeTurnstile: () =>
          Effect.fail(
            ReviewChallengeError.make({ message: "Turnstile failed" }),
          ),
        submitReview: () => assert.fail(),
      });
      queryClient.invalidateQueries = () => assert.fail();
      yield* assertResult(
        () =>
          observer.mutate({
            action: "upsert",
            slug: "shop",
            rating: 5,
            body: "",
            invited: false,
          }),
        { error: "verification" },
      );
      assert.equal(queryClient.isMutating(), 0);
      queryClient.clear();
    }),
);

effectTest(
  "edits verify again and rejected deletes do not refresh reviews",
  () =>
    Effect.gen(function* () {
      const { queryClient, observer } = setup({
        executeTurnstile: () => Effect.succeed("edit-token"),
        submitReview: ({ data }) => {
          assert.equal(data.turnstileToken, "edit-token");
          assert.equal(data.body, "");
          assert.equal(data.invited, true);
          return Promise.resolve(savedReview);
        },
        deleteReview: () =>
          Promise.resolve({ ok: false, error: "unauthorized" }),
      });
      yield* assertResult(
        () =>
          observer.mutate({
            action: "upsert",
            slug: "shop",
            rating: 3,
            body: "",
            invited: true,
          }),
        { error: null },
      );
      queryClient.invalidateQueries = () => assert.fail();
      yield* assertResult(
        () => observer.mutate({ action: "delete", slug: "shop" }),
        {
          error: "unauthorized",
        },
      );
      assert.equal(queryClient.isMutating(), 0);
      queryClient.clear();
    }),
);

effectTest(
  "network failures propagate without retrying and release pending state",
  () =>
    Effect.gen(function* () {
      const failure = new Error("Unexpected test call");
      let calls = 0;
      const { queryClient, observer } = setup({
        deleteReview: () => {
          calls++;
          return failTestPromise(failure);
        },
      });
      yield* assertFails(
        Effect.promise(() =>
          observer.mutate({ action: "delete", slug: "shop" }),
        ),
        (error) => error === failure,
      );
      assert.equal(calls, 1);
      assert.equal(queryClient.isMutating(), 0);
      queryClient.clear();
    }),
);

effectTest(
  "server rejections preserve their result and skip review cache refresh",
  () =>
    Effect.gen(function* () {
      for (const error of ["unauthorized", "verification"] as const) {
        const { queryClient, observer } = setup({
          submitReview: () =>
            Promise.resolve(
              error === "verification"
                ? { ok: false, error, errorCodes: ["invalid-input-response"] }
                : { ok: false, error },
            ),
        });
        queryClient.invalidateQueries = () =>
          assert.fail("Rejected submissions must not refresh");
        yield* assertResult(
          () =>
            observer.mutate({
              action: "upsert",
              slug: "shop",
              rating: 5,
              body: "",
              invited: false,
            }),
          { error },
        );
        assert.equal(queryClient.isMutating(), 0);
        queryClient.clear();
      }
    }),
);

effectTest(
  "refresh failures preserve their cause and never resubmit a successful write",
  () =>
    Effect.gen(function* () {
      const failure = new Error("Refresh failed");
      let writes = 0;
      const { queryClient, observer } = setup({
        submitReview: () => {
          writes++;
          return Promise.resolve(savedReview);
        },
      });
      queryClient.invalidateQueries = () => failTestPromise(failure);
      yield* assertFails(
        Effect.promise(() =>
          observer.mutate({
            action: "upsert",
            slug: "shop",
            rating: 5,
            body: "",
            invited: false,
          }),
        ),
        (error) => error === failure,
      );
      assert.equal(writes, 1);
      assert.equal(queryClient.isMutating(), 0);
      queryClient.clear();
    }),
);

effectTest("held ratings report the hold so the form can say so", () =>
  Effect.gen(function* () {
    const { queryClient, observer } = setup({
      submitReview: () =>
        Promise.resolve({ ok: true, ratingStatus: "pending" }),
    });
    queryClient.invalidateQueries = () => Promise.resolve();
    yield* assertResult(
      () =>
        observer.mutate({
          action: "upsert",
          slug: "shop",
          rating: 1,
          body: "",
          invited: false,
        }),
      { error: null, held: true },
    );
    queryClient.clear();
  }),
);

effectTest(
  "overlapping saves for different items each get their own result",
  () =>
    Effect.gen(function* () {
      const first = yield* Deferred.make<{
        ok: true;
        ratingStatus: "pending";
      }>();
      const { queryClient, observer } = setup({
        submitReview: ({ data }) =>
          data.itemSlug === "first"
            ? first.pipe(Deferred.await, runTestPromise)
            : Promise.resolve(savedReview),
      });
      queryClient.invalidateQueries = () => Promise.resolve();
      const second = new MutationObserver(queryClient, observer.options);
      const review = {
        action: "upsert",
        rating: 4,
        body: "",
        invited: false,
      } as const;
      const firstResult = observer.mutate({
        ...review,
        slug: "first",
      } as const);
      const secondResult = second.mutate({
        ...review,
        slug: "second",
      } as const);
      yield* Deferred.succeed(first, {
        ok: true,
        ratingStatus: "pending",
      } as const);
      yield* assertResult(() => firstResult, {
        error: null,
        held: true,
      });
      yield* assertResult(() => secondResult, {
        error: null,
      });
      queryClient.clear();
    }),
);
