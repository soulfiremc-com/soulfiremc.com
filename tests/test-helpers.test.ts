import assert from "node:assert/strict";
import { Clock, Effect, Fiber } from "effect";
import { effectTest } from "./effect-test";
import { assertFails, rejection } from "./support/effect";
import { encodeJsonEffect } from "./support/json";
import { mockTimers, tick } from "./support/timers";

effectTest("mockTimers fires timers only when tick reaches them", () =>
  Effect.gen(function* () {
    yield* mockTimers({ apis: ["setTimeout", "Date"], now: 1000 });
    // Effect.sleep waits on setTimeout, and the default clock reads Date.
    const sleeper = yield* Effect.forkChild(
      Effect.sleep("500 millis").pipe(Effect.andThen(Clock.currentTimeMillis)),
      { startImmediately: true },
    );
    const start = yield* Clock.currentTimeMillis;
    assert.equal(start, 1000);
    yield* tick(499);
    assert.equal(sleeper.pollUnsafe(), undefined);
    yield* tick(1);
    const woke = yield* Fiber.join(sleeper);
    assert.equal(woke, 1500);
  }),
);

effectTest("mockTimers restores the real timers when its scope closes", () =>
  Effect.gen(function* () {
    yield* Effect.scoped(mockTimers({ apis: ["setTimeout", "Date"], now: 0 }));
    const now = yield* Clock.currentTimeMillis;
    assert.ok(now > 0);
    // This sleep only ends on the real setTimeout.
    yield* Effect.sleep("1 millis");
  }),
);

effectTest("rejection gives the error a Promise rejects with", () =>
  Effect.gen(function* () {
    const failure = new Error("offline");
    const error = yield* rejection(() => Promise.reject(failure));
    assert.equal(error, failure);
  }),
);

effectTest("rejection fails when the Promise resolves", () =>
  assertFails(
    rejection(() => Promise.resolve("value")),
    {
      message: "Missing expected rejection.",
    },
  ),
);

effectTest("encodeJsonEffect writes the same text as JSON.stringify", () =>
  Effect.gen(function* () {
    const text = yield* encodeJsonEffect({
      a: [1, "x"],
      b: undefined,
      c: null,
    });
    assert.equal(text, '{"a":[1,"x"],"c":null}');
  }),
);
