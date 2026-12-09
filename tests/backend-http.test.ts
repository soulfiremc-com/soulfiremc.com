import { TestClock } from "effect/testing";
import assert from "node:assert/strict";
import test from "node:test";
import { Effect, Fiber, Result, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import { requestJson, requestText, requestVoid } from "@/lib/backend-http";
import { mockFetch, mockHttpClient } from "./support/http";

await test("HTTP timeouts abort the transport without starting another attempt", async (t) => {
  let signal: AbortSignal | undefined;
  const fetch = mockFetch(t, (_url, init) => {
    signal = init.signal ?? undefined;
    return new Promise<Response>(() => {});
  });
  await assert.rejects(
    Effect.runPromise(
      requestText("https://example.com", { timeoutMs: 20 }).pipe(
        Effect.provide(mockHttpClient),
      ),
    ),
    { reason: "timeout" },
  );
  assert.equal(signal?.aborted, true);
  assert.equal(fetch.mock.callCount(), 1);
});

await test("HTTP timeouts cover streaming response bodies", async (t) => {
  let aborted = false;
  mockFetch(t, (_url, init) => {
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
  await assert.rejects(
    Effect.runPromise(
      requestText("https://example.com", { timeoutMs: 20 }).pipe(
        Effect.provide(mockHttpClient),
      ),
    ),
    { reason: "timeout" },
  );
  assert.equal(aborted, true);
});

await test("HTTP retries network failures but never repeats writes or ignores Retry-After", async (t) => {
  let calls = 0;
  const fetch = mockFetch(t, () => {
    if (++calls === 1)
      return Promise.reject(new TypeError("Network unavailable"));
    return Promise.resolve(new Response("ok"));
  });
  assert.equal(
    await Effect.runPromise(
      requestText("https://example.com").pipe(Effect.provide(mockHttpClient)),
    ),
    "ok",
  );
  assert.equal(calls, 2);

  fetch.mock.mockImplementation(() =>
    Promise.resolve(new Response(null, { status: 503 })),
  );
  await assert.rejects(
    Effect.runPromise(
      HttpClientRequest.post("https://example.com").pipe(
        requestVoid,
        Effect.provide(mockHttpClient),
      ),
    ),
    { reason: "status" },
  );
  assert.equal(fetch.mock.callCount(), 3);

  fetch.mock.mockImplementation(() =>
    Promise.resolve(
      new Response(null, { status: 503, headers: { "Retry-After": "60" } }),
    ),
  );
  await assert.rejects(
    Effect.runPromise(
      requestText("https://example.com").pipe(Effect.provide(mockHttpClient)),
    ),
    { reason: "status" },
  );
  assert.equal(fetch.mock.callCount(), 4);
});

await test("invalid JSON is a decode failure rather than a retryable network failure", async (t) => {
  const fetch = mockFetch(t, () => Promise.resolve(new Response("not JSON")));
  await assert.rejects(
    Effect.runPromise(
      requestJson("https://example.com", Schema.Unknown).pipe(
        Effect.provide(mockHttpClient),
      ),
    ),
    { reason: "decode" },
  );
  assert.equal(fetch.mock.callCount(), 1);
});

await test("HTTP retries a broken response stream and preserves status errors when cleanup fails", async (t) => {
  let calls = 0;
  const fetch = mockFetch(t, () => {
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
  assert.equal(
    await Effect.runPromise(
      requestText("https://example.com").pipe(Effect.provide(mockHttpClient)),
    ),
    "complete",
  );
  assert.equal(calls, 2);
  fetch.mock.mockImplementation(() =>
    Promise.resolve(
      new Response(
        new ReadableStream({
          cancel() {
            throw new Error("Cleanup failed");
          },
        }),
        { status: 404 },
      ),
    ),
  );
  await assert.rejects(
    Effect.runPromise(
      requestText("https://example.com").pipe(Effect.provide(mockHttpClient)),
    ),
    { reason: "status", status: 404 },
  );
  assert.equal(fetch.mock.callCount(), 3);
});

await test("Effect-clock deadlines release pending headers even if transport ignores abort", async (t) => {
  let signal: AbortSignal | null | undefined;
  const fetch = mockFetch(t, (_url, init) => {
    signal = init.signal;
    return new Promise(() => {});
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* requestText("https://example.com").pipe(
        Effect.provide(mockHttpClient),
        Effect.result,
        Effect.forkChild,
      );
      yield* TestClock.adjust("5 seconds");
      const result = yield* Fiber.join(fiber);
      assert.ok(Result.isFailure(result));
      assert.equal(result.failure.reason, "timeout");
    }).pipe(Effect.provide(TestClock.layer())),
  );
  assert.equal(signal?.aborted, true);
  assert.equal(fetch.mock.callCount(), 1);
});

await test("body deadlines cancel and unlock a stream without relying on transport abort support", async (t) => {
  let cancelled = 0;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("partial"));
    },
    cancel() {
      cancelled++;
    },
  });
  mockFetch(t, () => Promise.resolve(new Response(body)));
  await Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* requestText("https://example.com").pipe(
        Effect.provide(mockHttpClient),
        Effect.result,
        Effect.forkChild,
      );
      yield* TestClock.adjust("5 seconds");
      const result = yield* Fiber.join(fiber);
      assert.ok(Result.isFailure(result));
      assert.equal(result.failure.reason, "timeout");
    }).pipe(Effect.provide(TestClock.layer())),
  );
  assert.equal(cancelled, 1);
  assert.equal(body.locked, false);
});

await test("oversized responses close their reader without replaying the request", async (t) => {
  let closed = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(11));
    },
    cancel() {
      closed = true;
    },
  });
  const fetch = mockFetch(t, () => Promise.resolve(new Response(body)));
  await assert.rejects(
    Effect.runPromise(
      requestText("https://example.com", { maxBytes: 10 }).pipe(
        Effect.provide(mockHttpClient),
      ),
    ),
    { reason: "decode", retryable: false },
  );
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(closed, true);
  assert.equal(body.locked, false);
});
