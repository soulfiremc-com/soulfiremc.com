import { sessionOptions } from "@better-auth-ui/core";
import { sessionOptionsServer } from "@better-auth-ui/core/server";
import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { Effect } from "effect";
import { auth } from "@/lib/auth";
import { authClient } from "@/lib/auth-client";
import { AUTH_UI_VIEW_PATHS } from "@/lib/auth-ui-config";
import { routeRequest } from "@/lib/effect-runtime";

const ROUTE_SESSION_STALE_TIME = 30_000;

type RouteSessionInput = {
  queryClient: QueryClient;
};

const ensureRouteSession = createIsomorphicFn()
  .server(({ queryClient }: RouteSessionInput) =>
    // oxlint-disable-next-line typescript/no-deprecated -- queryClient.query with static staleTime would change the 30 second session staleTime
    queryClient.ensureQueryData({
      ...sessionOptionsServer(auth, { headers: getRequestHeaders() }),
      staleTime: ROUTE_SESSION_STALE_TIME,
    }),
  )
  .client(({ queryClient }: RouteSessionInput) =>
    // oxlint-disable-next-line typescript/no-deprecated -- queryClient.query with static staleTime would change the 30 second session staleTime
    queryClient.ensureQueryData({
      ...sessionOptions(authClient),
      staleTime: ROUTE_SESSION_STALE_TIME,
    }),
  );

/** The signed-in session or `null`, cached for 30 seconds. */
export function loadRouteSession(input: RouteSessionInput) {
  return routeRequest(() => ensureRouteSession(input));
}

/** The signed-in session, or a redirect to sign-in that returns to `href`. */
export const requireRouteSession = Effect.fn("requireRouteSession")(function* (
  input: RouteSessionInput,
  href: string,
) {
  const session = yield* loadRouteSession(input);
  if (session) return session;
  return yield* Effect.fail(
    redirect({
      to: "/auth/$path",
      params: { path: AUTH_UI_VIEW_PATHS.auth.signIn },
      search: { redirectTo: href },
    }),
  );
});
