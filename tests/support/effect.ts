import assert from "node:assert/strict";
import { Cause, Effect, Exit, Predicate, Record as EffectRecord } from "effect";

type FailureMatcher =
  | RegExp
  | ((failure: unknown) => boolean)
  | Readonly<Record<string, unknown>>;

/** Match the failure that runPromise would expose, including defects. */
export const assertFails = <A, E, R>(
  self: Effect.Effect<A, E, R>,
  expected?: FailureMatcher,
) =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(self);
    assert.ok(Exit.isFailure(exit), "Missing expected rejection.");
    if (expected === undefined) return;
    const failure = Cause.squash(exit.cause);
    if (expected instanceof RegExp) {
      assert.match(String(failure), expected);
    } else if (typeof expected === "function") {
      assert.equal(expected(failure), true, "Failure predicate did not match.");
    } else {
      const fields = EffectRecord.keys(expected);
      assert.ok(fields.length > 0, "Expected at least one failure field.");
      for (const key of fields) {
        assert.ok(
          Predicate.hasProperty(failure, key),
          `Missing failure field: ${key}`,
        );
        assert.deepEqual(failure[key], expected[key], `Failure field: ${key}`);
      }
    }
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
