import { SecureRandom } from "effect/crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { Effect, Layer } from "effect";
import {
  getExpectedTurnstileHostname,
  validateTurnstileTokenEffect,
} from "@/lib/turnstile";
import { effectTest } from "./effect-test";
import { withEnv } from "./support/env";
import { mockFetchScoped, mockHttpClient } from "./support/http";

const validateTurnstileToken = (
  input: Parameters<typeof validateTurnstileTokenEffect>[0],
) =>
  validateTurnstileTokenEffect(input).pipe(
    Effect.match({
      onFailure: (error) => ({
        success: false,
        errorCodes: error.errorCodes,
      }),
      onSuccess: () => ({ success: true, errorCodes: [] as string[] }),
    }),
  );

// validateTurnstileTokenEffect reads the secret through ConfigProvider.fromEnv().
const testLayer = (secret: string | undefined) =>
  Layer.mergeAll(
    SecureRandom.layerWebCrypto,
    mockHttpClient,
    Layer.effectDiscard(withEnv("REVIEW_TURNSTILE_SECRET_KEY", secret)),
  );

effectTest(
  "Turnstile validates tokens and configuration before making requests",
  () =>
    Effect.gen(function* () {
      const fetch = yield* mockFetchScoped(() =>
        Promise.resolve(Response.json({ success: true })),
      );
      for (const token of ["", "x".repeat(2049)]) {
        const result = yield* validateTurnstileToken({ token });
        assert.deepEqual(result, {
          success: false,
          errorCodes: ["invalid-input-response"],
        });
      }
      const withoutSecret = yield* validateTurnstileToken({ token: "token" });
      assert.deepEqual(withoutSecret, {
        success: false,
        errorCodes: ["missing-input-secret"],
      });
      assert.equal(fetch.mock.callCount(), 0);
    }),
  { layer: testLayer(undefined) },
);

effectTest(
  "Turnstile checks response schemas, action and hostname without retrying tokens",
  () =>
    Effect.gen(function* () {
      const input = {
        token: "token",
        remoteIp: "192.0.2.1",
        expectedAction: "review",
        expectedHostname: "example.com",
      };
      const fetch = yield* mockFetchScoped((_url, init) => {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double implements only the members this test uses
        const form = init.body as FormData;
        assert.equal(init.method, "POST");
        assert.equal(init.cache, "no-store");
        assert.equal(form.get("secret"), "test-secret");
        assert.equal(form.get("response"), "token");
        assert.equal(form.get("remoteip"), "192.0.2.1");
        assert.ok(form.get("idempotency_key"));
        assert.ok(init.signal instanceof AbortSignal);
        return Promise.resolve(
          Response.json({
            success: true,
            action: "review",
            hostname: "example.com",
          }),
        );
      });
      const accepted = yield* validateTurnstileToken(input);
      assert.deepEqual(accepted, { success: true, errorCodes: [] });

      for (const [payload, expected] of [
        [
          { success: false, "error-codes": ["timeout-or-duplicate"] },
          "timeout-or-duplicate",
        ],
        [
          { success: true, action: "other", hostname: "example.com" },
          "action-mismatch",
        ],
        [
          { success: true, action: "review", hostname: "other.com" },
          "hostname-mismatch",
        ],
        [{ success: "true" }, "internal-error"],
      ] as const) {
        fetch.mock.mockImplementation(() =>
          Promise.resolve(Response.json(payload)),
        );
        const rejected = yield* validateTurnstileToken(input);
        assert.deepEqual(rejected, { success: false, errorCodes: [expected] });
      }
      const before = fetch.mock.callCount();
      fetch.mock.mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 503 })),
      );
      const unavailable = yield* validateTurnstileToken(input);
      assert.deepEqual(unavailable, {
        success: false,
        errorCodes: ["internal-error"],
      });
      assert.equal(fetch.mock.callCount(), before + 1);
    }),
  { layer: testLayer("test-secret") },
);

await test("Turnstile expects the bare request hostname without its port", () => {
  assert.equal(
    getExpectedTurnstileHostname("SoulFireMC.com"),
    "soulfiremc.com",
  );
  assert.equal(
    getExpectedTurnstileHostname("preview.example.com:8443"),
    "preview.example.com",
  );
  for (const host of ["localhost:3000", "127.0.0.1:8787", "[::1]:3000"]) {
    assert.equal(getExpectedTurnstileHostname(host), null);
  }
});
