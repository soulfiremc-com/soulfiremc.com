import { Clock, Duration, Effect, Stream } from "effect";
import { Atom } from "effect/reactivity";

/**
 * The latest of the sorted `deadlines` that has passed, or 0 before the first.
 * The atom emits again as each later deadline passes.
 */
export function makePromotionTimeAtom(deadlines: readonly number[]) {
  const latest = (now: number) =>
    deadlines.findLast((deadline) => deadline <= now) ?? 0;
  return Atom.make(
    Clock.currentTimeMillis.pipe(
      Effect.map((start) =>
        Stream.make(latest(start)).pipe(
          Stream.concat(
            Stream.fromIterable(
              deadlines.filter((deadline) => deadline > start),
            ).pipe(
              Stream.mapEffect((deadline) =>
                Clock.currentTimeMillis.pipe(
                  Effect.flatMap((now) =>
                    Effect.sleep(Duration.millis(deadline - now)),
                  ),
                  Effect.as(deadline),
                ),
              ),
            ),
          ),
        ),
      ),
      Stream.unwrap,
    ),
  );
}
