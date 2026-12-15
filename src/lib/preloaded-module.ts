import { useAtomSet } from "@effect/atom-react";
import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import { use } from "react";
import { routeRequest } from "./effect-runtime";
import { websiteRuntime } from "./atom-runtime";

/** TanStack can start a chunk before React mounts. During hydration an already
 * loaded module must be available synchronously, without a second suspension. */
export function preloadedModule<T extends object>(load: () => Promise<T>) {
  let loaded: T | undefined;
  let pending: Promise<T> | undefined;

  function request() {
    return (pending ??= load());
  }

  const preload = Effect.gen(function* () {
    if (loaded) return loaded;
    const attempt = request();
    const result = yield* routeRequest(() => attempt).pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          if (pending === attempt) pending = undefined;
        }),
      ),
    );
    loaded = result;
    return result;
  });

  // A render can begin before the router has warmed this module. Keep that
  // request alive even if its first consumer suspends or unmounts.
  const loadAtom = websiteRuntime.fn(() => preload).pipe(Atom.keepAlive);

  function useModule() {
    const start = useAtomSet(loadAtom);
    if (loaded) return loaded;
    if (!pending) start();
    return use(request());
  }

  return { preload, useModule };
}
