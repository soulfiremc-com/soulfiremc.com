import assert from "node:assert/strict";
import test from "node:test";
import { Effect } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { toast } from "sonner";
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
const settle = () => Effect.runPromise(Effect.yieldNow);

await test("a saved review reports whether its rating is held", async () => {
  const held = save(() => Effect.succeed({ error: null, held: true }));
  const saved = save(() => Effect.succeed({ error: null }));
  await settle();
  assert.deepEqual(held, ["held"]);
  assert.deepEqual(saved, ["saved"]);
});

await test("signed-out visitors and expired sessions are asked to sign in", async () => {
  let requests = 0;
  const signedOut = save(
    () => {
      requests++;
      return Effect.succeed({ error: null });
    },
    { signedIn: false },
  );
  const expired = save(() => Effect.succeed({ error: "unauthorized" }));
  await settle();
  assert.equal(requests, 0);
  assert.deepEqual(signedOut, ["sign-in"]);
  assert.deepEqual(expired, ["sign-in"]);
});

await test("save failures show a toast and skipped saves stay silent", async () => {
  const toasts = toast.getToasts().length;
  const skipped = save(() => Effect.succeed({ error: null, skipped: true }));
  await settle();
  assert.deepEqual(skipped, []);
  assert.equal(toast.getToasts().length, toasts);

  const failed = save(() => offline);
  await settle();
  assert.deepEqual(failed, []);
  assert.equal(lastToast(), "reviews.errors.saveFailed");

  save(() => Effect.succeed({ error: "verification" }));
  await settle();
  assert.equal(lastToast(), "reviews.verificationFailed");
});

await test("a save finishes after its form unmounts", async () => {
  let finish!: (result: ReviewMutationResult) => void;
  const events: string[] = [];
  const registry = AtomRegistry.make();
  const atom = saveReviewAtom({ itemType: "proxy", slug: "unmounted" });
  const unmount = registry.mount(atom);
  registry.set(atom, {
    review,
    invited: false,
    signedIn: true,
    upsertReview: () =>
      Effect.callback<ReviewMutationResult>((resume) => {
        finish = (result) => {
          resume(Effect.succeed(result));
        };
      }),
    t: (key) => key,
    onSignInRequired: () => {
      events.push("sign-in");
    },
    onSaved: () => {
      events.push("saved");
    },
  });
  unmount();
  await settle();
  finish({ error: null });
  await settle();
  assert.deepEqual(events, ["saved"]);
});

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

await test("removing a review reports sign-in, success, and failures", async () => {
  const removed = remove(Effect.succeed({ error: null }));
  const expired = remove(Effect.succeed({ error: "unauthorized" }));
  await settle();
  assert.deepEqual(removed, ["removed"]);
  assert.equal(lastToast(), "reviews.reviewRemoved");
  assert.deepEqual(expired, ["sign-in"]);

  remove(offline);
  await settle();
  assert.equal(lastToast(), "reviews.errors.removeFailed");
});
