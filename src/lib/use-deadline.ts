import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useMemo } from "react";
import { makePromotionTimeAtom } from "@/lib/promotion-time";

/** Returns the latest crossed deadline. The stream stops once the deadline passes. */
export function useDeadline(deadline: number) {
  const atom = useMemo(
    () => makePromotionTimeAtom(Number.isFinite(deadline) ? [deadline] : []),
    [deadline],
  );
  return AsyncResult.getOrElse(useAtomValue(atom), () => undefined);
}
