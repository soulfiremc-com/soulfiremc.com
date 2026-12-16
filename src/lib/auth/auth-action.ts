import { getAuthErrorCode } from "@better-auth-ui/core";
import { Effect, Schema } from "effect";
import { Atom } from "effect/reactivity";
import { websiteRuntime } from "@/lib/atom-runtime";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class AuthRequestError extends Schema.TaggedError<
  AuthRequestError,
  { readonly brand: unique symbol }
>()("AuthRequestError", {
  cause: Schema.Unknown,
}) {}

/**
 * Runs one Better Auth call, such as a mutation's `mutateAsync`. The
 * mutation keeps its own pending state, cache updates, and error toasts.
 */
export function authRequest<A>(run: () => PromiseLike<A>) {
  return Effect.tryPromise({
    try: run,
    catch: (cause) => AuthRequestError.make({ cause }),
  });
}

/**
 * The Better Auth error behind a failed request, or the error itself. Auth
 * atoms reject with `AuthRequestError`, so forms unwrap it before they show
 * the error inline or match its error code.
 */
export function authErrorCause(error: unknown): unknown {
  return Schema.is(AuthRequestError)(error) ? error.cause : error;
}

/**
 * Runs a mutation whose own handlers already report a failure, such as the
 * error toaster, so the form shows no second error. Each form uses its own
 * key, so forms do not cancel each other.
 */
export const reportedAuthMutationAtom = Atom.family((name: string) =>
  websiteRuntime.fn((mutate: () => PromiseLike<unknown>) =>
    authRequest(mutate).pipe(Effect.catch(() => Effect.logDebug("Auth action failed")), Effect.withSpan(name)),
  ),
);

/**
 * Signs in with a password. An unverified email sends the visitor to the
 * verification step instead of showing an error, and every other failure
 * reaches the form.
 */
export const passwordSignInAtom = websiteRuntime.fn(
  Effect.fn("passwordSignIn")(function* ({
    signIn,
    onEmailNotVerified,
  }: {
    signIn: () => Promise<unknown>;
    onEmailNotVerified: () => void;
  }) {
    yield* authRequest(signIn).pipe(
      Effect.catchIf(
        (error) => getAuthErrorCode(error.cause) === "EMAIL_NOT_VERIFIED",
        () => Effect.sync(onEmailNotVerified),
      ),
    );
  }),
);

/** Logs a Better Auth UI failure through the Effect logger. */
export const logAuthUiErrorAtom = websiteRuntime.fn(
  ({ message, error }: { message: string; error: unknown }) =>
    Effect.logError(message, error),
);
