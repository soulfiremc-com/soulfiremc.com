import { useAtomValue } from "@effect/atom-react";
import { Clock, Stream } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";

// All mounted rows share one clock. Unmounting the last row stops it.
const clock = Atom.make(
  Stream.tick("1 minute").pipe(Stream.mapEffect(() => Clock.currentTimeMillis)),
);
export function useRelativeTime() {
  return AsyncResult.getOrElse(useAtomValue(clock), () => undefined);
}
