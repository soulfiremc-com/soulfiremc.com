import { failTestPromise } from "../effect-test";
import { mock } from "node:test";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";

type Fetch = typeof globalThis.fetch;
type FetchMock = (url: string, init: RequestInit) => Promise<Response>;

const requestUrl = (input: Parameters<Fetch>[0]) =>
  input instanceof Request ? input.url : input.toString();
const unexpected: Fetch = (input) =>
  failTestPromise(new Error(`Unexpected request: ${requestUrl(input)}`));
let active: Fetch = unexpected;

/**
 * Sends the test HTTP client's requests to a mock until the scope closes. Use
 * it in `effectTest` bodies, whose scope ends with the test.
 */
export const mockFetchScoped = (implementation: FetchMock) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const fetch = mock.fn(implementation);
      active = (input, init) => fetch(requestUrl(input), init ?? {});
      return fetch;
    }),
    () =>
      Effect.sync(() => {
        active = unexpected;
      }),
  );

/** An HTTP client that sends requests to the current `mockFetchScoped` mock. */
export const mockHttpClient = Layer.merge(
  FetchHttpClient.layer,
  Layer.succeed(FetchHttpClient.Fetch, (input, init) => active(input, init)),
);

/** Reads a request body that the HTTP client encoded as UTF-8 bytes. */
export function requestBodyText(init: RequestInit): string {
  return init.body instanceof Uint8Array
    ? new TextDecoder().decode(init.body)
    : "";
}

/**
 * Requests a page from a running site and gives the Web response. The 15
 * second deadline covers the response headers. Provide `FetchHttpClient.layer`.
 */
export const requestSite = (
  url: URL,
  init: { redirect?: RequestRedirect } = {},
) =>
  HttpClient.get(url).pipe(
    Effect.flatMap((response) =>
      response.pipe(HttpClientResponse.toWeb, Effect.fromOption),
    ),
    Effect.timeout("15 seconds"),
    Effect.provideService(FetchHttpClient.RequestInit, init),
  );
