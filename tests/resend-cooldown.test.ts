import assert from "node:assert/strict";
import test from "node:test";
import { Effect } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { makeResendCooldown } from "@/lib/auth/use-resend-cooldown";

// Waits one event loop turn so the stream can emit after a mocked timer fires.
const nextTurn = Effect.callback<undefined>((resume) => {
  setImmediate(() => {
    resume(Effect.undefined);
  });
});

const tick = async (t: test.TestContext, ms: number) => {
  t.mock.timers.tick(ms);
  await Effect.runPromise(nextTurn);
};

await test("the resend cooldown counts down once a second and restarts", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { start, remaining } = makeResendCooldown(2);
  const registry = AtomRegistry.make();
  const unmount = registry.mount(remaining);
  const seconds = () =>
    AsyncResult.getOrElse(registry.get(remaining), () => -1);

  assert.equal(seconds(), 2);
  await tick(t, 1000);
  assert.equal(seconds(), 1);
  await tick(t, 1000);
  assert.equal(seconds(), 0);
  await tick(t, 5000);
  assert.equal(seconds(), 0);

  registry.set(start, { seconds: 3, run: 1 });
  assert.equal(seconds(), 3);
  await tick(t, 1000);
  assert.equal(seconds(), 2);
  // Starting again while counting resets to the full length.
  registry.set(start, { seconds: 3, run: 2 });
  assert.equal(seconds(), 3);
  unmount();
});
