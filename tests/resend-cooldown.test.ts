import assert from "node:assert/strict";
import { Effect } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { makeResendCooldown } from "@/lib/auth/use-resend-cooldown";
import { effectTest } from "./effect-test";
import { mockTimers, tick } from "./support/timers";

effectTest("the resend cooldown counts down once a second and restarts", () =>
  Effect.gen(function* () {
    yield* mockTimers({ apis: ["setTimeout"] });
    const { start, remaining } = makeResendCooldown(2);
    const registry = AtomRegistry.make();
    const unmount = registry.mount(remaining);
    const seconds = () =>
      AsyncResult.getOrElse(registry.get(remaining), () => -1);

    assert.equal(seconds(), 2);
    yield* tick(1000);
    assert.equal(seconds(), 1);
    yield* tick(1000);
    assert.equal(seconds(), 0);
    yield* tick(5000);
    assert.equal(seconds(), 0);

    registry.set(start, { seconds: 3, run: 1 });
    assert.equal(seconds(), 3);
    yield* tick(1000);
    assert.equal(seconds(), 2);
    // Starting again while counting resets to the full length.
    registry.set(start, { seconds: 3, run: 2 });
    assert.equal(seconds(), 3);
    unmount();
  }),
);
