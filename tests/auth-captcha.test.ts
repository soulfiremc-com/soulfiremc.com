import assert from "node:assert/strict";
import { mock } from "node:test";
import { Effect } from "effect";
import { memoryAdapter } from "better-auth/adapters/memory";
import { betterAuth } from "better-auth/minimal";
import { captcha, emailOTP, username } from "better-auth/plugins";
import { CAPTCHA_ENDPOINTS } from "@/lib/auth/captcha-endpoints";
import { readTestBody, effectTest } from "./effect-test";
import { encodeJsonEffect } from "./support/json";

function createAuth() {
  return betterAuth({
    baseURL: "http://localhost:3000",
    secret: "test-secret-that-is-long-enough-for-better-auth",
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
    }),
    rateLimit: { enabled: false },
    emailAndPassword: { enabled: true },
    plugins: [
      username(),
      emailOTP({ sendVerificationOTP: () => Promise.resolve() }),
      captcha({
        provider: "cloudflare-turnstile",
        secretKey: "test-turnstile-secret",
        endpoints: CAPTCHA_ENDPOINTS,
      }),
    ],
  });
}

/** Posts a JSON body to the Better Auth handler. */
const post = (
  auth: ReturnType<typeof createAuth>,
  path: string,
  body: unknown,
) =>
  encodeJsonEffect(body).pipe(
    Effect.flatMap((json) =>
      Effect.promise(() =>
        auth.handler(
          new Request(`http://localhost:3000/api/auth${path}`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
            },
            body: json,
          }),
        ),
      ),
    ),
  );

effectTest(
  "sign-in and reset endpoints reject requests without a captcha token",
  () =>
    Effect.gen(function* () {
      const fetchMock = yield* Effect.acquireRelease(
        Effect.sync(() =>
          mock.method(globalThis, "fetch", () =>
            Promise.resolve(Response.json({ success: true })),
          ),
        ),
        (fetch) =>
          Effect.sync(() => {
            fetch.mock.restore();
          }),
      );
      const auth = createAuth();
      const requests: [string, unknown][] = [
        ["/sign-in/email", { email: "a@example.com", password: "password123" }],
        ["/sign-in/username", { username: "someone", password: "password123" }],
        [
          "/sign-up/email",
          { email: "a@example.com", password: "password123", name: "A" },
        ],
        ["/request-password-reset", { email: "a@example.com" }],
        ["/email-otp/request-password-reset", { email: "a@example.com" }],
        ["/forget-password/email-otp", { email: "a@example.com" }],
      ];
      for (const [path, body] of requests) {
        const response = yield* post(auth, path, body);
        assert.equal(response.status, 400, path);
        const error = yield* readTestBody(() =>
          response.json<{ code?: string }>(),
        );
        assert.equal(error.code, "MISSING_RESPONSE", path);
      }
      assert.equal(fetchMock.mock.callCount(), 0);
    }),
);

effectTest("email OTP resends work without a captcha token", () =>
  Effect.gen(function* () {
    const auth = createAuth();
    const response = yield* post(auth, "/email-otp/send-verification-otp", {
      email: "a@example.com",
      type: "email-verification",
    });
    assert.equal(response.status, 200);
  }),
);
