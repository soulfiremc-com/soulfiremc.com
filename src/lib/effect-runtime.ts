import {
  type AnyRedirect,
  isNotFound,
  isRedirect,
  type NotFoundError,
} from "@tanstack/react-router";
import { Cause, Effect, Option, Schema } from "effect";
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

/**
 * Ends the program with the signal's abort reason once the caller's signal
 * aborts. The reason is a host value, so it ends the run as a defect.
 */
function abortedBy(signal: AbortSignal) {
  return Effect.callback<never>((resume) => {
    const abort = () => {
      resume(Effect.die(signal.reason));
    };
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    return Effect.sync(() => {
      signal.removeEventListener("abort", abort);
    });
  });
}

/** Run at framework, HTTP, or SDK callbacks; compose Effects inside services. */
export function runWebsiteEffect<A, E>(
  program: Effect.Effect<A, E, HttpClient.HttpClient>,
  signal?: AbortSignal,
): Promise<A> {
  // The promise rejects with the value the run ends with. An abort interrupts
  // the program and rejects with the signal's reason.
  // oxlint-disable-next-line eslint/no-restricted-properties -- runWebsiteEffect is the site's Promise boundary for TanStack, HTTP and SDK callbacks.
  return Effect.runPromise(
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
      Effect.catchCause((cause) => {
        const failure = findFailure(cause);
        // TanStack Router follows its redirect and not-found values only
        // when they are thrown as they are. Framework serializers copy Error
        // properties, including private cause trees, so other failures keep
        // only their public message.
        return Effect.die(
          routeControl(failure) ?? new Error(publicMessage(failure)),
        );
      }),
      (run) =>
        signal === undefined ? run : Effect.raceFirst(run, abortedBy(signal)),
      Effect.provide(FetchHttpClient.layer),
    ),
  );
}

/** Warm the query cache without making the route fail. The query owns error reporting. */
export function prefetchQuery(query: () => PromiseLike<unknown>) {
  return runWebsiteEffect(
    routeRequest(query).pipe(
      Effect.catch(() => Effect.logDebug("Query prefetch failed")),
    ),
  );
}
