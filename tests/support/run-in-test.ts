import { Effect } from "effect";

/**
 * Gives a Promise runner with the test's services, for fetch mocks and other
 * callbacks that must return a Promise.
 */
export const runInTest = Effect.map(Effect.context(), Effect.runPromiseWith);
