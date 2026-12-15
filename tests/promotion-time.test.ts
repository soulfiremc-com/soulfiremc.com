import assert from "node:assert/strict";
import { Effect } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { makePromotionTimeAtom } from "@/lib/promotion-time";
import { effectTest } from "./effect-test";
import { mockTimers, tick } from "./support/timers";

effectTest("the promotion time moves to each deadline as it passes", () =>
  Effect.gen(function* () {
    yield* mockTimers({ apis: ["setTimeout", "Date"], now: 10_000 });
    const atom = makePromotionTimeAtom([5000, 12_000, 20_000]);
    const registry = AtomRegistry.make();
    const unmount = registry.mount(atom);
    const time = () => AsyncResult.getOrElse(registry.get(atom), () => -1);

    assert.equal(time(), 5000);
    yield* tick(1999);
    assert.equal(time(), 5000);
    yield* tick(1);
    assert.equal(time(), 12_000);
    yield* tick(8000);
    assert.equal(time(), 20_000);
    unmount();
  }),
);

effectTest("the promotion time is 0 before the first deadline", () =>
  Effect.gen(function* () {
    yield* mockTimers({ apis: ["setTimeout", "Date"], now: 1000 });
    const atom = makePromotionTimeAtom([5000]);
    const registry = AtomRegistry.make();
    const unmount = registry.mount(atom);
    assert.equal(
      AsyncResult.getOrElse(registry.get(atom), () => -1),
      0,
    );
    unmount();
  }),
);
