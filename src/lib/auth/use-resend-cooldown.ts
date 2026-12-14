"use client";

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Schedule, Stream } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { useCallback, useState } from "react";

/** Seconds a resend button stays disabled to keep users off the rate limit. */
export const RESEND_COOLDOWN_SECONDS = 60;

type CooldownStart = { readonly seconds: number; readonly run: number };

/**
 * A countdown that starts again on every write to `start`. Mount `remaining`
 * while the cooldown matters: unmounting it stops the timer.
 */
export function makeResendCooldown(initialSeconds: number) {
  const start = Atom.make<CooldownStart>({ seconds: initialSeconds, run: 0 });
  const remaining = Atom.make((get) => {
    const { seconds } = get(start);
    return Stream.make(seconds).pipe(
      Stream.concat(
        Stream.iterate(seconds - 1, (current) => current - 1).pipe(
          Stream.take(Math.max(seconds, 0)),
          Stream.schedule(Schedule.spaced("1 second")),
        ),
      ),
    );
  });
  return { start, remaining };
}

/**
 * Countdown state for "resend code" buttons.
 *
 * @param initialSeconds - Seconds to start at. Pass `0` when nothing has been
 *   sent yet, or the cooldown length when the flow arrives right after a send.
 */
export function useResendCooldown(initialSeconds = 0) {
  // Each button counts down on its own.
  const [atoms] = useState(() => makeResendCooldown(initialSeconds));
  const result = useAtomValue(atoms.remaining);
  const setStart = useAtomSet(atoms.start);
  const cooldown = AsyncResult.getOrElse(result, () => initialSeconds);

  // Stable so callers can start the cooldown from an effect without
  // re-running it on every render.
  const startCooldown = useCallback(
    (seconds = RESEND_COOLDOWN_SECONDS) => {
      setStart((current) => ({ seconds, run: current.run + 1 }));
    },
    [setStart],
  );

  return {
    cooldown,
    isCoolingDown: cooldown > 0,
    startCooldown,
  };
}
