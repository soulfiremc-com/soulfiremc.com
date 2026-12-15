import { Effect } from "effect";
import { runTestPromise } from "../effect-test";

/**
 * Gives a Promise runner with the test's services, such as its test clock, for
 * fetch mocks and other callbacks that must return a Promise.
 */
export const runInTest = Effect.map(
  Effect.context(),
  (context) =>
    <A, E>(effect: Effect.Effect<A, E>): Promise<A> =>
      effect.pipe(Effect.provideContext(context), runTestPromise),
);
