import { Effect } from "effect";
import { runTestPromise } from "../effect-test";

/**
 * Gives a Promise runner with the test's services, such as its test clock or
 * HTTP client, for fetch mocks and other callbacks that must return a Promise.
 */
export const runInTest = <R = never>() =>
  Effect.map(
    Effect.context<R>(),
    (context) =>
      <A, E>(effect: Effect.Effect<A, E, R>): Promise<A> =>
        effect.pipe(Effect.provideContext(context), runTestPromise),
  );
