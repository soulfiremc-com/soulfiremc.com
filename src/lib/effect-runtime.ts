import { createIsomorphicFn } from "@tanstack/react-start";
import { currentRequestId } from "./request-id.server";
import {
  createControlledPromise,
  type AnyRedirect,
  isNotFound,
  isRedirect,
  type NotFoundError,
} from "@tanstack/react-router";
import { Cause, Effect, Exit, Layer, Option, Schema, Result } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, type HttpClient } from "effect/http";

const requestId = createIsomorphicFn()
  .server(() => currentRequestId())
  .client(() => undefined);

const websiteLayer = Layer.merge(
  FetchHttpClient.layer,
  SecureRandom.layerWebCrypto,
);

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

/** Router controls and abort reasons belong to the caller. Other failures
 * cross the framework serializer with only a public message. */
function websiteResult<A, E>(
  exit: Exit.Exit<A, E>,
  signal?: AbortSignal,
): Result.Result<A, unknown> {
  if (Exit.isSuccess(exit)) return Result.succeed(exit.value);
  if (signal?.aborted && Cause.hasInterruptsOnly(exit.cause)) {
    return Result.fail(signal.reason);
  }
  const failure = findFailure(exit.cause);
  return Result.fail(
    routeControl(failure) ?? new Error(publicMessage(failure)),
  );
}

/** Run at framework, HTTP, or SDK callbacks; compose Effects inside services. */
export function runWebsiteEffect<A, E>(
  program: Effect.Effect<
    A,
    E,
    HttpClient.HttpClient | SecureRandom.SecureRandom
  >,
  signal?: AbortSignal,
): Promise<A> {
  const result = createControlledPromise<A>();
  const id = requestId();
  // oxlint-disable-next-line eslint/no-restricted-properties -- Promise boundary for HTTP, router and SDK callbacks.
  Effect.runCallback(
    program.pipe(
      Effect.tapCause((cause) => {
        if (Cause.hasInterruptsOnly(cause)) return Effect.void;
        if (cause.pipe(findFailure, routeControl)) return Effect.void;
        // Raw failures, nested causes and stacks can include SQL or provider credentials.
        const defect = Cause.hasDies(cause);
        const log = defect
          ? Effect.logError("Website effect failed")
          : Effect.logWarning("Website effect failed");
        return log.pipe(
          Effect.annotateLogs({
            category: defect ? "defect" : "failure",
            ...(id ? { requestId: id } : {}),
          }),
        );
      }),
      Effect.provide(websiteLayer),
    ),
    {
      signal,
      onExit(exit) {
        Result.match(websiteResult(exit, signal), {
          onSuccess: result.resolve,
          onFailure: result.reject,
        });
      },
    },
  );
  return result;
}

/** Warm the query cache without making the route fail. The query owns error reporting. */
export function prefetchQuery(query: () => PromiseLike<unknown>) {
  return runWebsiteEffect(
    routeRequest(query).pipe(
      Effect.catch(() => Effect.logDebug("Query prefetch failed")),
    ),
  );
}
