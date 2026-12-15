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
      // oxlint-disable-next-line effect-native/no-throw -- assert.throws checks the original failure against Node's matcher.
      throw error;
    };
    if (expected === undefined) assert.throws(fail);
    else assert.throws(fail, expected);
  });

/**
 * Calls a function that returns a Promise, such as a framework boundary, and
 * gives the error it rejects with. Fails the test when it resolves instead.
 */
export const rejection = (run: () => Promise<unknown>) =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(Effect.promise(run));
    assert.ok(Exit.isFailure(exit), "Missing expected rejection.");
    return Cause.squash(exit.cause);
  });
