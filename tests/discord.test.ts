import assert from "node:assert/strict";
import { test as bunTest } from "bun:test";
import test from "node:test";
import { Effect, Exit, Fiber } from "effect";
import {
  exchangeDiscordCodeEffect,
  fetchDiscordInviteEffect,
  getDiscordUserEffect,
  pushLinkedRoleMetadataEffect,
  resolveDiscordInviteCodeEffect,
  runWithDiscordLookupScope,
} from "@/lib/discord";
import { effectTest, runEffectTest } from "./effect-test";
import { assertFails } from "./support/effect";
import {
  mockFetch,
  mockFetchScoped,
  requestBodyText,
  mockHttpClient,
} from "./support/http";

const exchangeDiscordCode = (code: string, redirectUri: string) =>
  exchangeDiscordCodeEffect(code, redirectUri).pipe(
    Effect.provide(mockHttpClient),
  );
const getDiscordUser = (accessToken: string) =>
  getDiscordUserEffect(accessToken).pipe(Effect.provide(mockHttpClient));
const pushLinkedRoleMetadata = (
  ...args: Parameters<typeof pushLinkedRoleMetadataEffect>
) => pushLinkedRoleMetadataEffect(...args).pipe(Effect.provide(mockHttpClient));
const resolveDiscordInviteCode = (url: string, maxRedirects?: number) =>
  resolveDiscordInviteCodeEffect(url, maxRedirects).pipe(
    Effect.provide(mockHttpClient),
  );
const fetchDiscordInvite = (inviteUrlOrCode: string) =>
  fetchDiscordInviteEffect(inviteUrlOrCode).pipe(
    Effect.provide(mockHttpClient),
  );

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
        exchangeDiscordCode("one-use-code", "https://example.com/callback"),
        { status: 503 },
      );
      assert.equal(fetch.mock.callCount(), 1);
      fetch.mock.mockImplementation(() =>
        Promise.resolve(Response.json({ access_token: "incomplete" })),
      );
      yield* assertFails(
        exchangeDiscordCode("code", "https://example.com/callback"),
        { reason: "decode" },
      );
    }),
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
          if (++reads === 1) return Promise.reject(new TypeError("offline"));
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
      assert.equal((yield* getDiscordUser("token")).id, "123");
      assert.equal(reads, 2);
      fetch.mock.mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 503 })),
      );
      yield* assertFails(
        pushLinkedRoleMetadata("token", {
          platform_name: "SoulFire",
          platform_username: null,
          metadata: { verified_account: 0 },
        }),
        { status: 503 },
      );
      assert.equal(fetch.mock.callCount(), 3);
    }),
);

effectTest(
  "Discord OAuth requests read the client credentials from the environment",
  () =>
    Effect.gen(function* () {
      const original = { ...process.env };
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          process.env = original;
        }),
      );
      process.env["DISCORD_CLIENT_ID"] = "client-id";
      process.env["DISCORD_CLIENT_SECRET"] = "client-secret";
      const requests: { url: string; body: string }[] = [];
      yield* mockFetchScoped((url: string, init: RequestInit) => {
        requests.push({ url, body: requestBodyText(init) });
        return Promise.resolve(new Response(null, { status: 400 }));
      });

      yield* assertFails(
        exchangeDiscordCode("code", "https://example.com/callback"),
      );
      yield* assertFails(
        pushLinkedRoleMetadata("token", {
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
      assert.equal(
        yield* resolveDiscordInviteCode("https://example.com/start"),
        "resolved-code",
      );
      assert.equal(fetch.mock.callCount(), 2);
      assert.equal(
        yield* resolveDiscordInviteCode("https://discord.gg/direct-code"),
        "direct-code",
      );
      assert.equal(yield* resolveDiscordInviteCode("raw-code"), "raw-code");
      assert.equal(yield* resolveDiscordInviteCode("invalid url"), null);
      assert.equal(fetch.mock.callCount(), 2);

      fetch.mock.mockImplementation(() =>
        Promise.resolve(
          new Response(null, { status: 302, headers: { location: "/loop" } }),
        ),
      );
      assert.equal(
        yield* resolveDiscordInviteCode("https://example.com/loop", 3),
        null,
      );
      assert.equal(fetch.mock.callCount(), 5);
    }),
);

bunTest(
  "concurrent Discord lookups share a request and release the slot after failure",
  () =>
    runWithDiscordLookupScope(() =>
      runEffectTest(() =>
        Effect.gen(function* () {
          let finish!: (response: Response) => void;
          const fetch = yield* mockFetchScoped(
            () =>
              new Promise<Response>((resolve) => {
                finish = resolve;
              }),
          );
          const code = crypto.randomUUID();
          const lookups = [
            yield* Effect.forkChild(fetchDiscordInvite(code), {
              startImmediately: true,
            }),
            yield* Effect.forkChild(fetchDiscordInvite(code), {
              startImmediately: true,
            }),
          ];
          finish(Response.json({ code, approximate_member_count: 42 }));
          assert.deepEqual(yield* Fiber.joinAll(lookups), [
            { code, approximate_member_count: 42 },
            { code, approximate_member_count: 42 },
          ]);
          assert.equal(fetch.mock.callCount(), 1);

          fetch.mock.mockImplementation(() =>
            Promise.resolve(new Response(null, { status: 404 })),
          );
          assert.deepEqual(
            yield* Effect.all(
              [fetchDiscordInvite(code), fetchDiscordInvite(code)],
              { concurrency: "unbounded" },
            ),
            [null, null],
          );
          assert.equal(fetch.mock.callCount(), 2);
          fetch.mock.mockImplementation(() =>
            Promise.resolve(Response.json({ code })),
          );
          assert.deepEqual(yield* fetchDiscordInvite(code), { code });
          assert.equal(fetch.mock.callCount(), 3);
        }),
      ),
    ),
);

bunTest(
  "interrupted Discord lookups release waiters and allow the next request",
  () =>
    runWithDiscordLookupScope(() =>
      runEffectTest(() =>
        Effect.gen(function* () {
          let signal: AbortSignal | undefined;
          const fetch = yield* mockFetchScoped(
            (_url: string, init: RequestInit) => {
              signal = init.signal ?? undefined;
              return new Promise<Response>(() => {});
            },
          );
          const code = crypto.randomUUID();
          const leader = yield* Effect.forkChild(fetchDiscordInvite(code), {
            startImmediately: true,
          });
          const waiter = yield* Effect.forkChild(fetchDiscordInvite(code), {
            startImmediately: true,
          });
          yield* Fiber.interrupt(leader);
          assert.equal(Exit.isFailure(yield* Fiber.await(waiter)), true);
          assert.equal(signal?.aborted, true);
          assert.equal(fetch.mock.callCount(), 1);
          fetch.mock.mockImplementation(() =>
            Promise.resolve(Response.json({ code })),
          );
          assert.deepEqual(yield* fetchDiscordInvite(code), { code });
          assert.equal(fetch.mock.callCount(), 2);
        }),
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
                return Promise.reject(new Error("cache unavailable"));
              return Promise.resolve(entries.get(key)?.clone());
            },
            put(key: string, response: Response) {
              if (cacheUnavailable)
                return Promise.reject(new Error("cache unavailable"));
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
      assert.equal(
        (yield* fetchDiscordInvite("https://example.com/cache-test"))
          ?.approximate_member_count,
        42,
      );
      assert.equal(fetch.mock.callCount(), 2);
      assert.equal(
        (yield* fetchDiscordInvite("https://example.com/cache-test"))?.code,
        "cached-code",
      );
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
      assert.equal(yield* fetchDiscordInvite("cached-code"), null);
      assert.ok(deleted.includes(key));
      assert.equal(
        entries.get(key)?.headers.get("cache-control"),
        "public, max-age=60",
      );
      const count = fetch.mock.callCount();
      assert.equal(yield* fetchDiscordInvite("cached-code"), null);
      assert.equal(fetch.mock.callCount(), count);

      cacheUnavailable = true;
      fetch.mock.mockImplementation(() =>
        Promise.resolve(Response.json({ code: "no-cache" })),
      );
      assert.deepEqual(yield* fetchDiscordInvite("no-cache"), {
        code: "no-cache",
      });
    }),
);

// Each simulated request runs its own Effect inside its own lookup scope, as
// the Worker does for every request.
await test("Discord pending lookups stay within their request scope", async (t) => {
  const code = crypto.randomUUID();
  const fetch = mockFetch(t, () => Promise.resolve(Response.json({ code })));
  const responses: unknown[] = [];
  const requests = Array.from({ length: 2 }, () =>
    runWithDiscordLookupScope(() =>
      runEffectTest(() =>
        Effect.all([fetchDiscordInvite(code), fetchDiscordInvite(code)], {
          concurrency: "unbounded",
        }).pipe(Effect.map((response) => responses.push(response))),
      ),
    ),
  );
  await Promise.all(requests);
  assert.deepEqual(responses, [
    [{ code }, { code }],
    [{ code }, { code }],
  ]);
  assert.equal(fetch.mock.callCount(), 2);
});
