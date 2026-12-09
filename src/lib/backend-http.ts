import { Effect, Schedule, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class ExternalRequestError extends Schema.TaggedError<
  ExternalRequestError,
  { readonly brand: unique symbol }
>()("ExternalRequestError", {
  url: Schema.String,
  reason: Schema.Literals(["transport", "status", "timeout", "decode"]),
  status: Schema.optionalKey(Schema.Finite),
  retryable: Schema.Boolean,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

export type RequestOptions = {
  timeoutMs?: number;
  retries?: number;
  maxBytes?: number;
};

type RequestInput = string | HttpClientRequest.HttpClientRequest;

// Each attempt owns its request scope. Closing it aborts a pending request and
// releases an unread or partly read body, including on timeout.
function request(
  input: RequestInput,
  readBody: boolean,
  {
    timeoutMs = 5000,
    retries = 2,
    maxBytes = 8 * 1024 * 1024,
  }: RequestOptions = {},
) {
  const httpRequest =
    typeof input === "string" ? HttpClientRequest.get(input) : input;
  const url = httpRequest.url;
  const canRetry =
    httpRequest.method === "GET" || httpRequest.method === "HEAD";
  const failure = (cause: unknown) =>
    ExternalRequestError.make({
      url,
      reason: "transport",
      retryable: true,
      cause,
    });
  return Effect.scoped(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient.pipe(
        Effect.map(HttpClient.withScope),
      );
      const response = yield* client
        .execute(httpRequest)
        .pipe(Effect.mapError(failure));
      if (response.status < 200 || response.status >= 300)
        return yield* ExternalRequestError.make({
          url,
          reason: "status",
          status: response.status,
          retryable:
            (response.status === 408 || response.status >= 500) &&
            response.headers["retry-after"] === undefined,
        });
      if (!readBody) return "";
      let length = 0;
      return yield* response.stream.pipe(
        Stream.mapError(failure),
        Stream.mapEffect((chunk) => {
          length += chunk.byteLength;
          return length > maxBytes
            ? Effect.fail(
                ExternalRequestError.make({
                  url,
                  reason: "decode",
                  retryable: false,
                }),
              )
            : Effect.succeed(chunk);
        }),
        Stream.decodeText,
        Stream.mkString,
      );
    }),
  ).pipe(
    Effect.retry({
      times: retries,
      schedule: Schedule.exponential("100 millis"),
      while: (error) => canRetry && error.retryable,
    }),
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () =>
        Effect.fail(
          ExternalRequestError.make({
            url,
            reason: "timeout",
            retryable: false,
          }),
        ),
    }),
  );
}

export function requestJson<A>(
  input: RequestInput,
  schema: Schema.Decoder<A>,
  options?: RequestOptions,
) {
  const url = typeof input === "string" ? input : input.url;
  return request(input, true, options).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(schema))),
    Effect.mapError((cause) =>
      Schema.is(ExternalRequestError)(cause)
        ? cause
        : ExternalRequestError.make({
            url,
            reason: "decode",
            retryable: false,
            cause,
          }),
    ),
  );
}

export function requestText(input: RequestInput, options?: RequestOptions) {
  return request(input, true, options);
}

export function requestVoid(input: RequestInput, options?: RequestOptions) {
  return request(input, false, options).pipe(Effect.asVoid);
}
