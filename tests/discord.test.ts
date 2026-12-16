import { SecureRandom } from "effect/crypto";
import assert from "node:assert/strict";
import { test as bunTest } from "bun:test";
import { Deferred, Effect, Exit, Fiber, Layer } from "effect";
import type { HttpClient } from "effect/http";
import {
  exchangeDiscordCodeEffect,
  fetchDiscordInviteEffect,
  getDiscordUserEffect,
  pushLinkedRoleMetadataEffect,
  resolveDiscordInviteCodeEffect,
  runWithDiscordLookupScope,
} from "@/lib/discord";
import { failTestPromise, effectTest, runEffectTest } from "./effect-test";
import { assertFails } from "./support/effect";
import {
  mockFetchScoped,
  requestBodyText,
  mockHttpClient,
} from "./support/http";
import { runInTest } from "./support/run-in-test";
import { withEnv } from "./support/env";
import { randomUuid } from "./support/random";

// Each test sends its Discord requests to its fetch mock.
const options = {
  layer: Layer.merge(mockHttpClient, SecureRandom.layerWebCrypto),
};

effectTest(
  "Discord validates OAuth responses and never retries a token exchange",
  () =>
    Effect.gen(function* () {
      const fetch = yield* mockFetchScoped(
        (_url: string, init: RequestInit) => {
          assert.equal(init.method, "POST");
          assert.ok(init.signal instanceof AbortSignal);
          assert.equal(
            new URLSearchParams(requestBodyText(init)).get("code"),
            "one-use-code",
          );
          return Promise.resolve(new Response(null, { status: 503 }));
        },
      );
      yield* assertFails(
        exchangeDiscordCodeEffect(
          "one-use-code",
          "https://example.com/callback",
        ),
        { status: 503 },
      );
      assert.equal(fetch.mock.callCount(), 1);
      fetch.mock.mockImplementation(() =>
        Promise.resolve(Response.json({ access_token: "incomplete" })),
      );
      yield* assertFails(
        exchangeDiscordCodeEffect("code", "https://example.com/callback"),
        { reason: "decode" },
      );
    }),
  options,
);

effectTest(
  "Discord user reads retry transient failures and metadata writes remain single attempts",
  () =>
    Effect.gen(function* () {
      let reads = 0;
      const fetch = yield* mockFetchScoped(
        (_url: string, init: RequestInit) => {
          assert.equal(
            new Headers(init.headers).get("authorization"),
            "Bearer token",
          );
          if (++reads === 1) return failTestPromise(new TypeError("offline"));
          return Promise.resolve(
            Response.json({
              id: "123",
              username: "bot",
              discriminator: "0",
              avatar: null,
            }),
          );
        },
      );
      const user = yield* getDiscordUserEffect("token");
      assert.equal(user.id, "123");
      assert.equal(reads, 2);
      fetch.mock.mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 503 })),
      );
      yield* assertFails(
        pushLinkedRoleMetadataEffect("token", {
          platform_name: "SoulFire",
          platform_username: null,
          metadata: { verified_account: 0 },
        }),
        { status: 503 },
      );
      assert.equal(fetch.mock.callCount(), 3);
    }),
  options,
);

effectTest(
  "Discord OAuth requests read the client credentials from the environment",
  () =>
    Effect.gen(function* () {
      yield* withEnv("DISCORD_CLIENT_ID", "client-id");
      yield* withEnv("DISCORD_CLIENT_SECRET", "client-secret");
      const requests: { url: string; body: string }[] = [];
      yield* mockFetchScoped((url: string, init: RequestInit) => {
        requests.push({ url, body: requestBodyText(init) });
        return Promise.resolve(new Response(null, { status: 400 }));
      });

      yield* assertFails(
        exchangeDiscordCodeEffect("code", "https://example.com/callback"),
      );
      yield* assertFails(
        pushLinkedRoleMetadataEffect("token", {
          platform_name: "SoulFire",
          platform_username: null,
          metadata: {},
        }),
      );

      const [exchange, push] = requests;
      assert.ok(exchange && push);
      const exchangeBody = new URLSearchParams(exchange.body);
      assert.equal(exchangeBody.get("client_id"), "client-id");
      assert.equal(exchangeBody.get("client_secret"), "client-secret");
      assert.ok(
        push.url.endsWith("/users/@me/applications/client-id/role-connection"),
      );
      assert.equal(
        push.body,
        '{"platform_name":"SoulFire","platform_username":null,"metadata":{}}',
      );
    }),
  options,
);

effectTest(
  "Discord resolves relative redirects, bounds redirect loops, and accepts direct codes",
  () =>
    Effect.gen(function* () {
      const fetch = yield* mockFetchScoped((url: string, init: RequestInit) => {
        assert.equal(init.redirect, "manual");
        assert.ok(init.signal instanceof AbortSignal);
        return Promise.resolve(
          new Response(null, {
            status: 302,
            headers: {
              location: url.endsWith("/start")
                ? "/next"
                : "https://discord.gg/resolved-code",
            },
          }),
        );
      });
      const redirected = yield* resolveDiscordInviteCodeEffect(
        "https://example.com/start",
      );
      assert.equal(redirected, "resolved-code");
      assert.equal(fetch.mock.callCount(), 2);
      const direct = yield* resolveDiscordInviteCodeEffect(
        "https://discord.gg/direct-code",
      );
      assert.equal(direct, "direct-code");
      const raw = yield* resolveDiscordInviteCodeEffect("raw-code");
      assert.equal(raw, "raw-code");
      const invalid = yield* resolveDiscordInviteCodeEffect("invalid url");
      assert.equal(invalid, null);
      assert.equal(fetch.mock.callCount(), 2);

      fetch.mock.mockImplementation(() =>
        Promise.resolve(
          new Response(null, { status: 302, headers: { location: "/loop" } }),
        ),
      );
      const looped = yield* resolveDiscordInviteCodeEffect(
        "https://example.com/loop",
        3,
      );
      assert.equal(looped, null);
      assert.equal(fetch.mock.callCount(), 5);
    }),
  options,
);

bunTest(
  "concurrent Discord lookups share a request and release the slot after failure",
  () =>
    runWithDiscordLookupScope(() =>
      runEffectTest(
        () =>
          Effect.gen(function* () {
            const runPromise = yield* runInTest();
            const response = yield* Deferred.make<Response>();
            const fetch = yield* mockFetchScoped(() =>
              Deferred.await(response).pipe(runPromise),
            );
            // Each test runs in its own lookup scope, so a fixed code is isolated.
            const code = "concurrent-code";
            const first = yield* Effect.forkChild(
              fetchDiscordInviteEffect(code),
              {
                startImmediately: true,
              },
            );
            const second = yield* Effect.forkChild(
              fetchDiscordInviteEffect(code),
              {
                startImmediately: true,
              },
            );
            yield* Deferred.succeed(
              response,
              Response.json({ code, approximate_member_count: 42 }),
            );
            const invites = yield* Fiber.joinAll([first, second]);
            assert.deepEqual(invites, [
              { code, approximate_member_count: 42 },
              { code, approximate_member_count: 42 },
            ]);
            assert.equal(fetch.mock.callCount(), 1);

            fetch.mock.mockImplementation(() =>
              Promise.resolve(new Response(null, { status: 404 })),
            );
            const missing = yield* Effect.all(
              [fetchDiscordInviteEffect(code), fetchDiscordInviteEffect(code)],
              { concurrency: "unbounded" },
            );
            assert.deepEqual(missing, [null, null]);
            assert.equal(fetch.mock.callCount(), 2);
            fetch.mock.mockImplementation(() =>
              Promise.resolve(Response.json({ code })),
            );
            const invite = yield* fetchDiscordInviteEffect(code);
            assert.deepEqual(invite, { code });
            assert.equal(fetch.mock.callCount(), 3);
          }),
        options,
      ),
    ),
);

bunTest(
  "interrupted Discord lookups release waiters and allow the next request",
  () =>
    runWithDiscordLookupScope(() =>
      runEffectTest(
        () =>
          Effect.gen(function* () {
            const runPromise = yield* runInTest();
            let signal: AbortSignal | undefined;
            const fetch = yield* mockFetchScoped(
              (_url: string, init: RequestInit) => {
                signal = init.signal ?? undefined;
                // The request never answers, so only the interruption ends it.
                return runPromise(Effect.never);
              },
            );
            // Each test runs in its own lookup scope, so a fixed code is isolated.
            const code = "interrupted-code";
            const leader = yield* Effect.forkChild(
              fetchDiscordInviteEffect(code),
              {
                startImmediately: true,
              },
            );
            const waiter = yield* Effect.forkChild(
              fetchDiscordInviteEffect(code),
              {
                startImmediately: true,
              },
            );
            yield* Fiber.interrupt(leader);
            const waited = yield* Fiber.await(waiter);
            assert.equal(Exit.isFailure(waited), true);
            assert.equal(signal?.aborted, true);
            assert.equal(fetch.mock.callCount(), 1);
            fetch.mock.mockImplementation(() =>
              Promise.resolve(Response.json({ code })),
            );
            const invite = yield* fetchDiscordInviteEffect(code);
            assert.deepEqual(invite, { code });
            assert.equal(fetch.mock.callCount(), 2);
          }),
        options,
      ),
    ),
);

effectTest(
  "Discord retains Cloudflare cache TTLs, negative entries, and cache failure fallbacks",
  () =>
    Effect.gen(function* () {
      const original = Object.getOwnPropertyDescriptor(globalThis, "caches");
      const entries = new Map<string, Response>();
      const deleted: string[] = [];
      let cacheUnavailable = false;
      Object.defineProperty(globalThis, "caches", {
        configurable: true,
        value: {
          default: {
            match(key: string) {
              if (cacheUnavailable)
                return failTestPromise(new Error("cache unavailable"));
              return Promise.resolve(entries.get(key)?.clone());
            },
            put(key: string, response: Response) {
              if (cacheUnavailable)
                return failTestPromise(new Error("cache unavailable"));
              entries.set(key, response.clone());
              return Promise.resolve();
            },
            delete(key: string) {
              deleted.push(key);
              return Promise.resolve(entries.delete(key));
            },
          },
        },
      });
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          if (original) Object.defineProperty(globalThis, "caches", original);
          else Reflect.deleteProperty(globalThis, "caches");
        }),
      );
      const fetch = yield* mockFetchScoped((url: string) =>
        Promise.resolve(
          url.startsWith("https://example.com")
            ? new Response(null, {
                status: 302,
                headers: { location: "https://discord.gg/cached-code" },
              })
            : Response.json({
                code: "cached-code",
                approximate_member_count: 42,
              }),
        ),
      );
      const fetched = yield* fetchDiscordInviteEffect(
        "https://example.com/cache-test",
      );
      assert.equal(fetched?.approximate_member_count, 42);
      assert.equal(fetch.mock.callCount(), 2);
      const cached = yield* fetchDiscordInviteEffect(
        "https://example.com/cache-test",
      );
      assert.equal(cached?.code, "cached-code");
      assert.equal(fetch.mock.callCount(), 2);
      assert.deepEqual(
        [...entries.values()]
          .map((entry) => entry.headers.get("cache-control"))
          .toSorted((a, b) => (a ?? "").localeCompare(b ?? "")),
        ["public, max-age=600", "public, max-age=86400"],
      );

      const key = [...entries.keys()].find((candidate) =>
        candidate.endsWith("/invite/cached-code"),
      );
      assert.ok(key);
      entries.set(key, Response.json({ value: { code: 123 } }));
      fetch.mock.mockImplementation(() =>
        Promise.resolve(
          Response.json({
            code: "cached-code",
            approximate_member_count: "invalid",
          }),
        ),
      );
      const invalidEntry = yield* fetchDiscordInviteEffect("cached-code");
      assert.equal(invalidEntry, null);
      assert.ok(deleted.includes(key));
      assert.equal(
        entries.get(key)?.headers.get("cache-control"),
        "public, max-age=60",
      );
      const count = fetch.mock.callCount();
      const negativeEntry = yield* fetchDiscordInviteEffect("cached-code");
      assert.equal(negativeEntry, null);
      assert.equal(fetch.mock.callCount(), count);

      cacheUnavailable = true;
      fetch.mock.mockImplementation(() =>
        Promise.resolve(Response.json({ code: "no-cache" })),
      );
      const uncached = yield* fetchDiscordInviteEffect("no-cache");
      assert.deepEqual(uncached, { code: "no-cache" });
    }),
  options,
);

// Each simulated request runs its own Effect inside its own lookup scope, as
// the Worker does for every request.
effectTest(
  "Discord pending lookups stay within their request scope",
  () =>
    Effect.gen(function* () {
      const code = yield* randomUuid;
      const fetch = yield* mockFetchScoped(() =>
        Promise.resolve(Response.json({ code })),
      );
      const runPromise = yield* runInTest<HttpClient.HttpClient>();
      const responses: unknown[] = [];
      // The lookup scope follows the Promise that starts inside it.
      const requests = Array.from({ length: 2 }, () =>
        runWithDiscordLookupScope(() =>
          Effect.all(
            [fetchDiscordInviteEffect(code), fetchDiscordInviteEffect(code)],
            { concurrency: "unbounded" },
          ).pipe(
            Effect.map((response) => responses.push(response)),
            runPromise,
          ),
        ),
      );
      yield* Effect.forEach(
        requests,
        (request) => Effect.promise(() => request),
        {
          concurrency: "unbounded",
        },
      );
      assert.deepEqual(responses, [
        [{ code }, { code }],
        [{ code }, { code }],
      ]);
      assert.equal(fetch.mock.callCount(), 2);
    }),
  options,
);
