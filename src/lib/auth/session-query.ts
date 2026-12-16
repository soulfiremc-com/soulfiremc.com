import type { AuthClient } from "@better-auth-ui/core";
import { queryOptions } from "@tanstack/react-query";
import { Effect } from "effect";
import {
  routeRequest,
  RouteLoadError,
  runWebsiteEffect,
} from "@/lib/effect-runtime";

const readSession = Effect.fn("auth.readSession")(function* (
  client: AuthClient,
  signal: AbortSignal,
) {
  const result = yield* routeRequest(() =>
    client.getSession({ fetchOptions: { signal } }),
  );
  if (result.error) return yield* RouteLoadError.make({ cause: result.error });
  return result.data;
});

/**
 * The session query that Better Auth UI runs, under the same query key, so
 * both read one cache entry and its sign-in and sign-out updates. Pages that
 * only show the session use this to avoid loading the Better Auth UI bundle.
 */
export function sessionQueryOptions(authClient: AuthClient) {
  return queryOptions({
    queryKey: ["auth", "getSession"],
    queryFn: ({ signal }) =>
      runWebsiteEffect(readSession(authClient, signal), signal),
  });
}
