import { isAPIError } from "better-auth/api";
import { Context, Effect, Schema } from "effect";
import type { auth } from "@/lib/auth";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class AuthApiError extends Schema.TaggedError<
  AuthApiError,
  { readonly brand: unique symbol }
>()("AuthApiError", {
  operation: Schema.String,
  /** The HTTP status of a Better Auth `APIError`, or 500 for other failures. */
  status: Schema.Finite,
  /** The Better Auth error message. It is not a public message. */
  detail: Schema.String,
  cause: Schema.Unknown,
}) {}

type Session = Awaited<ReturnType<typeof auth.api.getSession>>;

/** The Better Auth server calls that `AuthApi` wraps. */
type AuthServerApi = {
  readonly getSession: (input: {
    readonly headers: Headers;
    readonly query: { readonly disableCookieCache: boolean };
  }) => Promise<Session>;
};

/** Server-side Better Auth calls with typed failures. */
export class AuthApi extends Context.Service<
  AuthApi,
  {
    readonly getSession: (input: {
      readonly headers: Headers;
      readonly disableCookieCache: boolean;
    }) => Effect.Effect<Session, AuthApiError>;
  }
>()("soulfiremc.com/lib/auth-api/AuthApi") {}

export function toAuthApiError(operation: string, cause: unknown) {
  return isAPIError(cause)
    ? AuthApiError.make({
        operation,
        status: cause.statusCode,
        detail: cause.message,
        cause,
      })
    : AuthApiError.make({
        operation,
        status: 500,
        detail: cause instanceof Error ? cause.message : String(cause),
        cause,
      });
}

export function makeAuthApi(
  api: AuthServerApi,
): Context.Service.Shape<typeof AuthApi> {
  return {
    getSession: ({ headers, disableCookieCache }) =>
      Effect.tryPromise({
        try: () => api.getSession({ headers, query: { disableCookieCache } }),
        catch: (cause) => toAuthApiError("getSession", cause),
      }),
  };
}
