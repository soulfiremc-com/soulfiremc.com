import { TestClock } from "effect/testing";
import assert from "node:assert/strict";
import { Effect, Fiber, Result, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import { requestJson, requestText, requestVoid } from "@/lib/backend-http";
import { effectTest } from "./effect-test";
import { assertFails } from "./support/effect";
import { mockFetchScoped, mockHttpClient } from "./support/http";
import { runInTest } from "./support/run-in-test";

// Each test sends its requests to its fetch mock.
const options = { layer: mockHttpClient };

effectTest(
  "HTTP timeouts abort the transport without starting another attempt",
  () =>
    Effect.gen(function* () {
      const runPromise = yield* runInTest();
      let signal: AbortSignal | undefined;
      const fetch = yield* mockFetchScoped((_url, init) => {
        signal = init.signal ?? undefined;
        // The transport ignores the abort, so only the timeout ends the request.
        return runPromise(Effect.never);
      });
      yield* assertFails(
        requestText("https://example.com", { timeoutMs: 20 }),
        { reason: "timeout" },
      );
      assert.equal(signal?.aborted, true);
      assert.equal(fetch.mock.callCount(), 1);
    }),
  options,
);

effectTest(
  "HTTP timeouts cover streaming response bodies",
  () =>
    Effect.gen(function* () {
      let aborted = false;
      yield* mockFetchScoped((_url, init) => {
        const body = new ReadableStream({
          start(controller) {
            init.signal?.addEventListener("abort", () => {
              aborted = true;
              controller.error(new Error("aborted"));
            });
          },
        });
        return Promise.resolve(new Response(body));
      });
      yield* assertFails(
        requestText("https://example.com", { timeoutMs: 20 }),
        { reason: "timeout" },
      );
      assert.equal(aborted, true);
    }),
  options,
);

effectTest(
  "HTTP retries network failures but never repeats writes or ignores Retry-After",
  () =>
    Effect.gen(function* () {
      let calls = 0;
      const fetch = yield* mockFetchScoped(() => {
        if (++calls === 1)
          return Promise.reject(new TypeError("Network unavailable"));
        return Promise.resolve(new Response("ok"));
      });
      const text = yield* requestText("https://example.com");
      assert.equal(text, "ok");
      assert.equal(calls, 2);

      fetch.mock.mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 503 })),
      );
      yield* assertFails(
        HttpClientRequest.post("https://example.com").pipe(requestVoid),
        { reason: "status" },
      );
      assert.equal(fetch.mock.callCount(), 3);

      fetch.mock.mockImplementation(() =>
        Promise.resolve(
          new Response(null, { status: 503, headers: { "Retry-After": "60" } }),
        ),
      );
      yield* assertFails(requestText("https://example.com"), {
        reason: "status",
      });
      assert.equal(fetch.mock.callCount(), 4);
    }),
  options,
);

effectTest(
  "invalid JSON is a decode failure rather than a retryable network failure",
  () =>
    Effect.gen(function* () {
      const fetch = yield* mockFetchScoped(() =>
        Promise.resolve(new Response("not JSON")),
      );
      yield* assertFails(requestJson("https://example.com", Schema.Unknown), {
        reason: "decode",
      });
      assert.equal(fetch.mock.callCount(), 1);
    }),
  options,
);

effectTest(
  "HTTP retries a broken response stream and preserves status errors when cleanup fails",
  () =>
    Effect.gen(function* () {
      let calls = 0;
      const fetch = yield* mockFetchScoped(() => {
        if (++calls > 1) return Promise.resolve(new Response("complete"));
        return Promise.resolve(
          new Response(
            new ReadableStream({
              start(controller) {
                controller.error(new TypeError("Connection closed"));
              },
            }),
          ),
        );
      });
      const text = yield* requestText("https://example.com");
      assert.equal(text, "complete");
      assert.equal(calls, 2);
      fetch.mock.mockImplementation(() =>
        Promise.resolve(
          new Response(
            new ReadableStream({
              cancel() {
                // oxlint-disable-next-line effect-native/no-throw -- This test double must throw synchronously to exercise the caller's recovery path.
                throw new Error("Cleanup failed");
              },
            }),
            { status: 404 },
          ),
        ),
      );
      yield* assertFails(requestText("https://example.com"), {
        reason: "status",
        status: 404,
      });
      assert.equal(fetch.mock.callCount(), 3);
    }),
  options,
);

effectTest(
  "Effect-clock deadlines release pending headers even if transport ignores abort",
  () =>
    Effect.gen(function* () {
      const runPromise = yield* runInTest();
      let signal: AbortSignal | null | undefined;
      const fetch = yield* mockFetchScoped((_url, init) => {
        signal = init.signal;
        // The transport ignores the abort, so only the deadline ends the request.
        return runPromise(Effect.never);
      });
      const fiber = yield* requestText("https://example.com").pipe(
        Effect.result,
        Effect.forkChild,
      );
      yield* TestClock.adjust("5 seconds");
      const result = yield* Fiber.join(fiber);
      assert.ok(Result.isFailure(result));
      assert.equal(result.failure.reason, "timeout");
      assert.equal(signal?.aborted, true);
      assert.equal(fetch.mock.callCount(), 1);
    }),
  { ...options, testServices: true },
);

effectTest(
  "body deadlines cancel and unlock a stream without relying on transport abort support",
  () =>
    Effect.gen(function* () {
      let cancelled = 0;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("partial"));
        },
        cancel() {
          cancelled++;
        },
      });
      yield* mockFetchScoped(() => Promise.resolve(new Response(body)));
      const fiber = yield* requestText("https://example.com").pipe(
        Effect.result,
        Effect.forkChild,
      );
      yield* TestClock.adjust("5 seconds");
      const result = yield* Fiber.join(fiber);
      assert.ok(Result.isFailure(result));
      assert.equal(result.failure.reason, "timeout");
      assert.equal(cancelled, 1);
      assert.equal(body.locked, false);
    }),
  { ...options, testServices: true },
);

effectTest(
  "oversized responses close their reader without replaying the request",
  () =>
    Effect.gen(function* () {
      let closed = false;
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(11));
        },
        cancel() {
          closed = true;
        },
      });
      const fetch = yield* mockFetchScoped(() =>
        Promise.resolve(new Response(body)),
      );
      yield* assertFails(requestText("https://example.com", { maxBytes: 10 }), {
        reason: "decode",
        retryable: false,
      });
      assert.equal(fetch.mock.callCount(), 1);
      assert.equal(closed, true);
      assert.equal(body.locked, false);
    }),
  options,
);
