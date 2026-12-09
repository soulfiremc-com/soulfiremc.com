import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { DateTime, Effect, Schema } from "effect";
import { auth } from "@/lib/auth";
import { hasAdminRole } from "@/lib/auth/roles";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import {
  getOutboundClickTotals,
  type OutboundClickTotal,
} from "@/lib/outbound-click-count";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class OutboundClickSessionError extends Schema.TaggedError<
  OutboundClickSessionError,
  { readonly brand: unique symbol }
>()("OutboundClickSessionError", { cause: Schema.Unknown }) {}

export type GetOutboundClickTotalsResult =
  | { ok: true; sinceDay: string; totals: OutboundClickTotal[] }
  | { ok: false; error: "unauthorized" };

const REPORT_DAYS = 30;

// The check reads the session from the database, so a removed role takes
// effect at once instead of after the cookie cache expires.
function readIsAdmin(request: Request) {
  return Effect.tryPromise({
    try: () =>
      auth.api.getSession({
        headers: request.headers,
        query: { disableCookieCache: true },
      }),
    catch: (cause) => OutboundClickSessionError.make({ cause }),
  }).pipe(Effect.map((session) => hasAdminRole(session?.user.role)));
}

const getTotals = Effect.fn("OutboundClicks.adminTotals")(function* (
  request: Request,
) {
  if (!(yield* readIsAdmin(request))) {
    return { ok: false, error: "unauthorized" } as const;
  }
  const sinceDay = DateTime.formatIsoDateUtc(
    (yield* DateTime.now).pipe(DateTime.subtract({ days: REPORT_DAYS - 1 })),
  );
  const totals = yield* getOutboundClickTotals(sinceDay);
  return { ok: true, sinceDay, totals } as const;
});

export const getOutboundClickTotalsServerFn = createServerFn({
  method: "GET",
}).handler((): Promise<GetOutboundClickTotalsResult> => {
  const request = getRequest();
  return runWebsiteEffect(getTotals(request), request.signal);
});
