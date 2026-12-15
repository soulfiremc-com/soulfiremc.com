import assert from "node:assert/strict";
import { Deferred, Effect } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { toast } from "sonner";
import { effectTest } from "./effect-test";
import {
  removeReviewAtom,
  saveReviewAtom,
  type SaveReviewInput,
} from "@/lib/review-action-atoms";
import {
  ReviewMutationRequestError,
  type ReviewMutationResult,
} from "@/lib/review-mutations";

const item = { itemType: "account", slug: "shop" } as const;
const review = { rating: 4, body: "Fast delivery" };

function lastToast() {
  const shown = toast.getToasts().at(-1);
  return shown && "title" in shown ? shown.title : undefined;
}

function save(
  upsertReview: SaveReviewInput["upsertReview"],
  overrides: Partial<SaveReviewInput> = {},
) {
  const events: string[] = [];
  const registry = AtomRegistry.make();
  const atom = saveReviewAtom(item);
  registry.mount(atom);
  registry.set(atom, {
    review,
    invited: false,
    signedIn: true,
    upsertReview,
    t: (key) => key,
    onSignInRequired: () => {
      events.push("sign-in");
    },
    onSaved: ({ held }) => {
      events.push(held ? "held" : "saved");
    },
    ...overrides,
  });
  return events;
}

const offline = Effect.fail(
  ReviewMutationRequestError.make({ operation: "mutate", cause: "offline" }),
);

// Lets the atom fibers started by `registry.set` run to completion.
const settle = Effect.yieldNow;

effectTest("a saved review reports whether its rating is held", () =>
  Effect.gen(function* () {
    const held = save(() => Effect.succeed({ error: null, held: true }));
    const saved = save(() => Effect.succeed({ error: null }));
    yield* settle;
    assert.deepEqual(held, ["held"]);
    assert.deepEqual(saved, ["saved"]);
  }),
);

effectTest(
  "signed-out visitors and expired sessions are asked to sign in",
  () =>
    Effect.gen(function* () {
      let requests = 0;
      const signedOut = save(
        () => {
          requests++;
          return Effect.succeed({ error: null });
        },
        { signedIn: false },
      );
      const expired = save(() => Effect.succeed({ error: "unauthorized" }));
      yield* settle;
      assert.equal(requests, 0);
      assert.deepEqual(signedOut, ["sign-in"]);
      assert.deepEqual(expired, ["sign-in"]);
    }),
);

effectTest("save failures show a toast and skipped saves stay silent", () =>
  Effect.gen(function* () {
    const toasts = toast.getToasts().length;
    const skipped = save(() => Effect.succeed({ error: null, skipped: true }));
    yield* settle;
    assert.deepEqual(skipped, []);
    assert.equal(toast.getToasts().length, toasts);

    const failed = save(() => offline);
    yield* settle;
    assert.deepEqual(failed, []);
    assert.equal(lastToast(), "reviews.errors.saveFailed");

    save(() => Effect.succeed({ error: "verification" }));
    yield* settle;
    assert.equal(lastToast(), "reviews.verificationFailed");
  }),
);

effectTest("a save finishes after its form unmounts", () =>
  Effect.gen(function* () {
    const finish = yield* Deferred.make<ReviewMutationResult>();
    const events: string[] = [];
    const registry = AtomRegistry.make();
    const atom = saveReviewAtom({ itemType: "proxy", slug: "unmounted" });
    const unmount = registry.mount(atom);
    registry.set(atom, {
      review,
      invited: false,
      signedIn: true,
      upsertReview: () => Deferred.await(finish),
      t: (key) => key,
      onSignInRequired: () => {
        events.push("sign-in");
      },
      onSaved: () => {
        events.push("saved");
      },
    });
    unmount();
    yield* settle;
    yield* Deferred.succeed(finish, { error: null });
    yield* settle;
    assert.deepEqual(events, ["saved"]);
  }),
);

function remove(
  result: Effect.Effect<ReviewMutationResult, ReviewMutationRequestError>,
) {
  const events: string[] = [];
  const registry = AtomRegistry.make();
  const atom = removeReviewAtom(item);
  registry.mount(atom);
  registry.set(atom, {
    deleteReview: () => result,
    t: (key) => key,
    onSignInRequired: () => {
      events.push("sign-in");
    },
    onRemoved: () => {
      events.push("removed");
    },
  });
  return events;
}

effectTest("removing a review reports sign-in, success, and failures", () =>
  Effect.gen(function* () {
    const removed = remove(Effect.succeed({ error: null }));
    const expired = remove(Effect.succeed({ error: "unauthorized" }));
    yield* settle;
    assert.deepEqual(removed, ["removed"]);
    assert.equal(lastToast(), "reviews.reviewRemoved");
    assert.deepEqual(expired, ["sign-in"]);

    remove(offline);
    yield* settle;
    assert.equal(lastToast(), "reviews.errors.removeFailed");
  }),
);
