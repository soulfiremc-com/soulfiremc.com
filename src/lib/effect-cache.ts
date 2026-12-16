import { Effect, Option } from "effect";

/**
 * Runs `load` and keeps its value for the life of the Worker isolate. A
 * failed or interrupted load keeps nothing, so the next caller tries again.
 *
 * Callers that arrive during the first load run their own load instead of
 * waiting for it. Workers must not resume one request from the work of
 * another request.
 */
export function cacheSuccess<A, E, R>(
  load: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> {
  let cached = Option.none<A>();
  return Effect.suspend(() =>
    Option.isSome(cached)
      ? Effect.succeed(cached.value)
      : load.pipe(
          Effect.tap((value) =>
            Effect.sync(() => {
              cached = Option.some(value);
            }),
          ),
        ),
  );
}
