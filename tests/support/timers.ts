import { mock } from "node:test";
import { Effect } from "effect";

type MockTimersOptions = Parameters<typeof mock.timers.enable>[0];

/**
 * Replaces the real timers with node:test's mocked timers until the scope
 * closes. Use it for code that runs on real timers, such as atoms on the
 * website runtime. Move time with `tick`.
 */
export const mockTimers = (options: MockTimersOptions) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      mock.timers.enable(options);
    }),
    () =>
      Effect.sync(() => {
        mock.timers.reset();
      }),
  );

// A fiber that a mocked timer resumes continues in a later task.
const nextTask = Effect.callback<undefined>((resume) => {
  setImmediate(() => {
    resume(Effect.undefined);
  });
});

/** Moves the mocked timers forward and waits until the fibers they woke run. */
export const tick = (ms: number) =>
  Effect.sync(() => {
    mock.timers.tick(ms);
  }).pipe(Effect.andThen(nextTask));
