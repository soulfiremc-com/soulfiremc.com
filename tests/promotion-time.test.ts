import assert from "node:assert/strict";
import test from "node:test";
import { Effect } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { makePromotionTimeAtom } from "@/lib/promotion-time";

// The mocked clock fires the atom's sleep, and its fiber resumes in a later task.
const nextTask = Effect.callback<undefined>((resume) => {
  setImmediate(() => {
    resume(Effect.undefined);
  });
});

const tick = async (t: test.TestContext, ms: number) => {
  t.mock.timers.tick(ms);
  await Effect.runPromise(nextTask);
};

await test("the promotion time moves to each deadline as it passes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 10_000 });
  const atom = makePromotionTimeAtom([5000, 12_000, 20_000]);
  const registry = AtomRegistry.make();
  const unmount = registry.mount(atom);
  const time = () => AsyncResult.getOrElse(registry.get(atom), () => -1);

  assert.equal(time(), 5000);
  await tick(t, 1999);
  assert.equal(time(), 5000);
  await tick(t, 1);
  assert.equal(time(), 12_000);
  await tick(t, 8000);
  assert.equal(time(), 20_000);
  unmount();
});

await test("the promotion time is 0 before the first deadline", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const atom = makePromotionTimeAtom([5000]);
  const registry = AtomRegistry.make();
  const unmount = registry.mount(atom);
  assert.equal(
    AsyncResult.getOrElse(registry.get(atom), () => -1),
    0,
  );
  unmount();
});
