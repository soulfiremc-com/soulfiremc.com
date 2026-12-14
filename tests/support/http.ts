import { mock, type TestContext } from "node:test";
import { Effect, Layer, Option } from "effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";

type Fetch = typeof globalThis.fetch;
type FetchMock = (url: string, init: RequestInit) => Promise<Response>;

const requestUrl = (input: Parameters<Fetch>[0]) =>
  input instanceof Request ? input.url : input.toString();
const unexpected: Fetch = (input) =>
  Promise.reject(new Error(`Unexpected request: ${requestUrl(input)}`));
let active: Fetch = unexpected;

/** Sends the test HTTP client's requests to a mock for the rest of the test. */
export function mockFetch(t: TestContext, implementation: FetchMock) {
  const fetch = t.mock.fn(implementation);
  active = (input, init) => fetch(requestUrl(input), init ?? {});
  t.after(() => {
    active = unexpected;
  });
  return fetch;
}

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

/** An HTTP client that sends requests to the current `mockFetch` mock. */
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
 * Requests a page from a running site and hands back the Web response. The
 * 15 second deadline covers the response headers.
 */
export function requestSite(
  url: URL,
  init: { redirect?: RequestRedirect } = {},
): Promise<Response> {
  return Effect.runPromise(
    HttpClient.get(url).pipe(
      Effect.map((response) =>
        HttpClientResponse.toWeb(response).pipe(Option.getOrThrow),
      ),
      Effect.timeout("15 seconds"),
      Effect.provideService(FetchHttpClient.RequestInit, init),
      Effect.provide(FetchHttpClient.layer),
    ),
  );
}
