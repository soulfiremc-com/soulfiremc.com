import {
  type AnyRedirect,
  isNotFound,
  isRedirect,
  type NotFoundError,
} from "@tanstack/react-router";
import { Cause, Effect, Exit, Option, Schema } from "effect";
import { FetchHttpClient, type HttpClient } from "effect/http";

const GENERIC_MESSAGE = "Request failed";

/**
 * A TanStack Router redirect or not-found result. Route hooks fail with it,
 * and `runWebsiteEffect` throws it unchanged so the router can follow it.
 */
export type RouteControl = AnyRedirect | NotFoundError;

function routeControl(value: unknown): RouteControl | undefined {
  return isRedirect(value) || isNotFound(value) ? value : undefined;
}

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class RouteLoadError extends Schema.TaggedError<
  RouteLoadError,
  { readonly brand: unique symbol }
>()("RouteLoadError", {
  cause: Schema.Unknown,
}) {}

/**
 * Runs a route loader step, such as a server function or a lazy import. A
 * redirect or not-found result stays a route control value.
 */
export function routeRequest<A>(run: () => PromiseLike<A>) {
  return Effect.tryPromise({
    try: run,
    catch: (cause): RouteControl | RouteLoadError =>
      routeControl(cause) ?? RouteLoadError.make({ cause }),
  });
}

function findFailure(cause: Cause.Cause<unknown>) {
  return cause.pipe(Cause.findErrorOption, Option.getOrUndefined);
}

/** Typed failures own public messages. Defects can carry SQL or provider text. */
function publicMessage(failure: unknown): string {
  return failure instanceof Error && failure.message
    ? failure.message
    : GENERIC_MESSAGE;
}

/** Run at framework, HTTP, or SDK callbacks; compose Effects inside services. */
export function runWebsiteEffect<A, E>(
  program: Effect.Effect<A, E, HttpClient.HttpClient>,
  signal?: AbortSignal,
): Promise<A> {
  return Effect.runPromiseExit(
    program.pipe(
      // The thrown error drops causes, so keep them in the Worker logs.
      // Typed failures, such as a rejected sign-in or an unavailable
      // provider, are part of a workflow's contract. Only defects are bugs.
      // Route redirects and not-found results are not failures.
      Effect.tapCause((cause) => {
        if (Cause.hasInterruptsOnly(cause)) return Effect.void;
        if (cause.pipe(findFailure, routeControl)) return Effect.void;
        return Cause.hasDies(cause)
          ? Effect.logError("Website effect failed", cause)
          : Effect.logWarning("Website effect failed", cause);
      }),
      Effect.provide(FetchHttpClient.layer),
    ),
    { signal },
  ).then((exit) => {
    if (Exit.isSuccess(exit)) return exit.value;
    signal?.throwIfAborted();
    const failure = findFailure(exit.cause);
    const control = routeControl(failure);
    // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router follows its redirect and not-found values only when they are thrown as they are
    if (control) throw control;
    // Framework serializers copy Error properties, including private cause trees.
    throw new Error(publicMessage(failure));
  });
}
