import assert from "node:assert/strict";
import { Cause, Effect, Exit } from "effect";

/**
 * Checks that an Effect fails like `assert.rejects` checks a promise. The
 * matcher sees the same value that `Effect.runPromise` would reject with.
 */
export const assertFails = <A, E, R>(
  self: Effect.Effect<A, E, R>,
  expected?: Parameters<typeof assert.throws>[1],
) =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(self);
    assert.ok(Exit.isFailure(exit), "Missing expected rejection.");
    const error = Cause.squash(exit.cause);
    const fail = () => {
      throw error;
    };
    if (expected === undefined) assert.throws(fail);
    else assert.throws(fail, expected);
  });
