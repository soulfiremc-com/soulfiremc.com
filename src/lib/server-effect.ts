import type { SecureRandom } from "effect/crypto";
import { getRequest } from "@tanstack/react-start/server";
import { Effect } from "effect";
import type { HttpClient } from "effect/http";
import { auth } from "@/lib/auth";
import { AuthApi, makeAuthApi } from "@/lib/auth-api";
import { Database, database } from "@/lib/database";
import { type RouteControl, runWebsiteEffect } from "@/lib/effect-runtime";

const authApi = makeAuthApi({
  getSession: (input) => auth.api.getSession(input),
});

/** Typed failures become public errors; route controls are rethrown as they are. */
type ServerFailure = Error | RouteControl;

/** The services that server functions and server routes can use. */
export type ServerServices =
  | HttpClient.HttpClient
  | SecureRandom.SecureRandom
  | Database
  | AuthApi;

/**
 * Runs a server-side program with the request's database and Better Auth.
 * Failures become the same public errors as `runWebsiteEffect`.
 */
export function runServerEffect<A, E>(
  program: Effect.Effect<A, E, ServerServices>,
  signal?: AbortSignal,
) {
  return runWebsiteEffect(
    program.pipe(
      Effect.provideService(Database, database),
      Effect.provideService(AuthApi, authApi),
    ),
    signal,
  );
}

/**
 * A TanStack Start server function handler that runs an Effect. Pass it to
 * `.handler()`, after a `.validator()` with the input Schema. The compiler
 * replaces the whole handler in the client bundle, so its server imports stay
 * out of the browser.
 */
export function serverEffect<I, A, E extends ServerFailure = ServerFailure>(
  handler: (data: I, request: Request) => Effect.Effect<A, E, ServerServices>,
) {
  return ({ data }: { readonly data: I }): Promise<A> => {
    const request = getRequest();
    return runServerEffect(handler(data, request), request.signal);
  };
}
