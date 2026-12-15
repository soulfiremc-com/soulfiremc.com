import assert from "node:assert/strict";
import test from "node:test";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { Cause, Deferred, Effect, Exit } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { ReviewChallengeError } from "@/lib/review-challenge";
import {
  type ReviewMutationContext,
  reviewMutationAtom,
  reviewMutationKey,
  reviewMutationOptions,
  selectReviewMutationSlug,
} from "@/lib/review-mutations";

const savedReview = { ok: true, ratingStatus: "approved" } as const;

function deferred<T>() {
  const signal = Deferred.makeUnsafe<T>();
  return {
    promise: Deferred.await(signal).pipe(Effect.runPromise),
    resolve: (value: T) => {
      Deferred.doneUnsafe(signal, Exit.succeed(value));
    },
  };
}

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
    mutate: async (variables) => {
      registry.set(atom, { ...context, variables });
      const exit = await Effect.runPromiseExit(
        AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true }),
      );
      if (Exit.isSuccess(exit)) return exit.value;
      throw Cause.squash(exit.cause);
    },
  });
  return { queryClient, observer: new MutationObserver(queryClient, options) };
}

await test("pending mutations remain shared through verification and cache refresh", async () => {
  const verification = deferred<string>();
  const refresh = deferred<undefined>();
  const refreshStarted = deferred<undefined>();
  const { queryClient, observer } = setup({
    executeTurnstile: () => Effect.promise(() => verification.promise),
    submitReview: ({ data }) => {
      assert.equal(data.turnstileToken, "verified");
      return Promise.resolve(savedReview);
    },
  });
  queryClient.invalidateQueries = async (filters) => {
    assert.deepEqual(filters?.queryKey, ["reviews", "account"]);
    refreshStarted.resolve(undefined);
    await refresh.promise;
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
  verification.resolve("verified");
  await refreshStarted.promise;
  assert.equal(queryClient.isMutating(filters), 1);
  refresh.resolve(undefined);
  assert.deepEqual(await pending, { error: null });
  assert.equal(queryClient.isMutating(filters), 0);
  queryClient.clear();
});

await test("verification failures skip submission and invalidation and release pending state", async () => {
  const { queryClient, observer } = setup({
    executeTurnstile: () =>
      Effect.fail(ReviewChallengeError.make({ message: "Turnstile failed" })),
    submitReview: () => assert.fail(),
  });
  queryClient.invalidateQueries = () => assert.fail();
  assert.deepEqual(
    await observer.mutate({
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
});

await test("edits verify again and rejected deletes do not refresh reviews", async () => {
  const { queryClient, observer } = setup({
    executeTurnstile: () => Effect.succeed("edit-token"),
    submitReview: ({ data }) => {
      assert.equal(data.turnstileToken, "edit-token");
      assert.equal(data.body, "");
      assert.equal(data.invited, true);
      return Promise.resolve(savedReview);
    },
    deleteReview: () => Promise.resolve({ ok: false, error: "unauthorized" }),
  });
  assert.deepEqual(
    await observer.mutate({
      action: "upsert",
      slug: "shop",
      rating: 3,
      body: "",
      invited: true,
    }),
    { error: null },
  );
  queryClient.invalidateQueries = () => assert.fail();
  assert.deepEqual(await observer.mutate({ action: "delete", slug: "shop" }), {
    error: "unauthorized",
  });
  assert.equal(queryClient.isMutating(), 0);
  queryClient.clear();
});

await test("network failures propagate without retrying and release pending state", async () => {
  const failure = new Error("Unexpected test call");
  let calls = 0;
  const { queryClient, observer } = setup({
    deleteReview: () => {
      calls++;
      return Promise.reject(failure);
    },
  });
  await assert.rejects(
    observer.mutate({ action: "delete", slug: "shop" }),
    (error) => error === failure,
  );
  assert.equal(calls, 1);
  assert.equal(queryClient.isMutating(), 0);
  queryClient.clear();
});

await test("server rejections preserve their result and skip review cache refresh", async () => {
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
    assert.deepEqual(
      await observer.mutate({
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
});

await test("refresh failures preserve their cause and never resubmit a successful write", async () => {
  const failure = new Error("Refresh failed");
  let writes = 0;
  const { queryClient, observer } = setup({
    submitReview: () => {
      writes++;
      return Promise.resolve(savedReview);
    },
  });
  queryClient.invalidateQueries = () => Promise.reject(failure);
  await assert.rejects(
    observer.mutate({
      action: "upsert",
      slug: "shop",
      rating: 5,
      body: "",
      invited: false,
    }),
    (error) => error === failure,
  );
  assert.equal(writes, 1);
  assert.equal(queryClient.isMutating(), 0);
  queryClient.clear();
});

await test("held ratings report the hold so the form can say so", async () => {
  const { queryClient, observer } = setup({
    submitReview: () => Promise.resolve({ ok: true, ratingStatus: "pending" }),
  });
  queryClient.invalidateQueries = () => Promise.resolve();
  assert.deepEqual(
    await observer.mutate({
      action: "upsert",
      slug: "shop",
      rating: 1,
      body: "",
      invited: false,
    }),
    { error: null, held: true },
  );
  queryClient.clear();
});

await test("overlapping saves for different items each get their own result", async () => {
  const first = deferred<{ ok: true; ratingStatus: "pending" }>();
  const { queryClient, observer } = setup({
    submitReview: ({ data }) =>
      data.itemSlug === "first" ? first.promise : Promise.resolve(savedReview),
  });
  queryClient.invalidateQueries = () => Promise.resolve();
  const second = new MutationObserver(queryClient, observer.options);
  const review = {
    action: "upsert",
    rating: 4,
    body: "",
    invited: false,
  } as const;
  const firstResult = observer.mutate({ ...review, slug: "first" } as const);
  const secondResult = second.mutate({ ...review, slug: "second" } as const);
  first.resolve({ ok: true, ratingStatus: "pending" });
  assert.deepEqual(await firstResult, { error: null, held: true });
  assert.deepEqual(await secondResult, { error: null });
  queryClient.clear();
});
