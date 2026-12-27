import { inspect } from "node:util";
import { withRequestId } from "@/lib/request-id.server";
import assert from "node:assert/strict";
import { mock } from "node:test";
import { failTestPromise, effectTest } from "./effect-test";
import { defined } from "./support/defined";
import { assertFails, rejection } from "./support/effect";
import { encodeJsonEffect } from "./support/json";
import { runInTest } from "./support/run-in-test";
import { Deferred, Effect, Fiber, Record as EffectRecord } from "effect";
import { createElement } from "react";
import { render } from "react-email";
import { SHOPS } from "../src/lib/accounts-data";
import {
  AccountProviderSources,
  loadAllAccountStock,
} from "../src/lib/account-provider-workflows";
import {
  DocumentationSource,
  documentationPageText,
  fullDocumentationText,
  type DocumentationPage,
} from "../src/lib/content-workflows";
import { authNotificationEffects } from "../src/lib/auth-notifications";
import {
  EmailDeliveryError,
  WebsiteMailer,
  makeWebsiteMailer,
  type WebsiteEmail,
  type WebsiteEmailSubmission,
} from "../src/lib/resend";
import { ExternalRequestError } from "../src/lib/backend-http";
import { runWebsiteEffect } from "../src/lib/effect-runtime";
import { UnreviewableItemError } from "../src/lib/review-workflows";
import {
  Database,
  DatabaseError,
  makeDatabase,
  query,
} from "../src/lib/database";
import { db, reviewDb } from "../src/lib/db";

effectTest(
  "provider aggregation bounds concurrency and preserves each provider's result",
  () =>
    Effect.gen(function* () {
      let active = 0;
      let maximum = 0;
      const started = yield* Deferred.make<undefined>();
      const release = yield* Deferred.make<undefined>();
      const program = loadAllAccountStock().pipe(
        Effect.provideService(AccountProviderSources, {
          stock: (shop) =>
            Effect.gen(function* () {
              active++;
              maximum = Math.max(maximum, active);
              if (active === 4) yield* Deferred.succeed(started, undefined);
              yield* Deferred.await(release);
              return {
                stockByCategory: { "mfa-accounts": shop.slug.length },
              };
            }).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  active--;
                }),
              ),
            ),
          invite: () => Effect.succeed(null),
        }),
      );
      const fiber = yield* program.pipe(Effect.forkChild);
      yield* Deferred.await(started);
      assert.equal(maximum, 4);
      yield* Deferred.succeed(release, undefined);
      const results = yield* Fiber.join(fiber);
      assert.equal(EffectRecord.keys(results).length, SHOPS.length);
      for (const shop of SHOPS)
        assert.equal(
          defined(results[shop.slug]).stockByCategory?.["mfa-accounts"],
          shop.slug.length,
        );
      assert.equal(active, 0);
      assert.equal(maximum, 4);
    }),
);

effectTest(
  "cancelling provider aggregation closes all in-flight child programs",
  () =>
    Effect.gen(function* () {
      let started = 0;
      let closed = 0;
      const ready = yield* Deferred.make<undefined>();
      const fiber = yield* loadAllAccountStock().pipe(
        Effect.provideService(AccountProviderSources, {
          stock: () =>
            Effect.gen(function* () {
              if (++started === 4) yield* Deferred.succeed(ready, undefined);
              return yield* Effect.never;
            }).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  closed++;
                }),
              ),
            ),
          invite: () => Effect.succeed(null),
        }),
        Effect.forkChild,
      );
      yield* Deferred.await(ready);
      yield* Fiber.interrupt(fiber);
      assert.equal(started, 4);
      assert.equal(closed, 4);
    }),
);

effectTest(
  "documentation assembly preserves page order and content across bounded work",
  () =>
    Effect.gen(function* () {
      const pages: DocumentationPage[] = Array.from(
        { length: 9 },
        (_, index) => ({
          slugs: [String(index)],
          url: `/docs/${index}`,
          data: {
            title: `Page ${index}`,
            description: "Description",
            getText: () => Promise.resolve(`Body ${index}`),
          },
        }),
      );
      const source = {
        pages: Effect.succeed(pages),
        openapi: () => Effect.succeed("API contract"),
      };
      const text = yield* fullDocumentationText().pipe(
        Effect.provideService(DocumentationSource, source),
      );
      assert.equal(
        text,
        pages
          .map(
            (page, index) =>
              `# Page ${index}\nURL: ${page.url}\n\nDescription\n\nBody ${index}`,
          )
          .join("\n\n"),
      );
      const fallbackText = yield* documentationPageText({
        slugs: ["fallback"],
        url: "/docs/fallback",
        data: {},
      }).pipe(Effect.provideService(DocumentationSource, source));
      assert.equal(fallbackText, "# fallback\nURL: /docs/fallback\n\n");
      const openapiText = yield* documentationPageText({
        slugs: [],
        url: "/api",
        type: "openapi",
        data: {},
      }).pipe(Effect.provideService(DocumentationSource, source));
      assert.equal(openapiText, "API contract");
    }),
);

effectTest(
  "full documentation text leaves out generated API reference pages",
  () =>
    Effect.gen(function* () {
      const text = yield* fullDocumentationText().pipe(
        Effect.provideService(DocumentationSource, {
          pages: Effect.succeed([
            { slugs: ["guide"], url: "/docs/guide", data: { title: "Guide" } },
            {
              slugs: ["openapi", "call"],
              url: "/docs/openapi/call",
              type: "openapi",
              data: { title: "Call" },
            },
          ]),
          openapi: () => Effect.succeed("API contract"),
        }),
      );
      assert.equal(text, "# Guide\nURL: /docs/guide\n\n");
    }),
);

effectTest(
  "documentation cancellation stops pending page work before starting more pages",
  () =>
    Effect.gen(function* () {
      let started = 0;
      const ready = yield* Deferred.make<undefined>();
      // Page text that never arrives, so every started page stays pending.
      const blocked = yield* Deferred.make<string>();
      const runPromise = yield* runInTest();
      const pages = Array.from(
        { length: 10 },
        (_, index): DocumentationPage => ({
          slugs: [String(index)],
          url: `/docs/${index}`,
          data: {
            getText: () => {
              const wait = Deferred.await(blocked);
              return (
                ++started === 4
                  ? Deferred.succeed(ready, undefined).pipe(
                      Effect.andThen(wait),
                    )
                  : wait
              ).pipe(runPromise);
            },
          },
        }),
      );
      const fiber = yield* Effect.forkChild(
        fullDocumentationText().pipe(
          Effect.provideService(DocumentationSource, {
            pages: Effect.succeed(pages),
            openapi: () => Effect.succeed(""),
          }),
        ),
        { startImmediately: true },
      );
      yield* Deferred.await(ready);
      yield* Fiber.interrupt(fiber);
      assert.equal(started, 4);
    }),
);

effectTest(
  "authentication email programs keep destination, subject, tokens and expiry contracts",
  () =>
    Effect.gen(function* () {
      const messages: WebsiteEmail[] = [];
      const user = { id: "user", email: "current@example.com" };
      yield* Effect.gen(function* () {
        yield* authNotificationEffects.sendChangeEmailConfirmation({
          user,
          newEmail: "new@example.com",
          url: "https://example.com/confirm?token=private",
        });
        yield* authNotificationEffects.sendEmailOTP({
          email: user.email,
          otp: "123456",
          type: "sign-in",
        });
      }).pipe(
        Effect.provideService(WebsiteMailer, {
          send: (email) =>
            Effect.sync(() => {
              messages.push(email);
            }),
        }),
      );
      assert.equal(messages.length, 2);
      assert.equal(defined(messages[0]).to, "current@example.com");
      assert.equal(
        defined(messages[0]).subject,
        "Approve your email change for SoulFire",
      );
      assert.deepEqual(defined(messages[0]).react.props, {
        appName: "SoulFire",
        currentEmail: user.email,
        expirationMinutes: 60,
        logoURL: "https://soulfiremc.com/logo.png",
        newEmail: "new@example.com",
        url: "https://example.com/confirm?token=private",
      });
      assert.equal(
        defined(messages[1]).subject,
        "Your sign-in code for SoulFire",
      );
      assert.equal(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double implements only the members this test uses
        (defined(messages[1]).react.props as { verificationCode: string })
          .verificationCode,
        "123456",
      );
      assert.equal(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double implements only the members this test uses
        (defined(messages[1]).react.props as { expirationMinutes: number })
          .expirationMinutes,
        5,
      );
    }),
);

effectTest(
  "code emails name their purpose and submit a readable plain-text part",
  () =>
    Effect.gen(function* () {
      const submitted: WebsiteEmailSubmission[] = [];
      const mailer = makeWebsiteMailer((email) => {
        submitted.push(email);
        return Effect.succeed({ error: null });
      });
      yield* Effect.gen(function* () {
        yield* authNotificationEffects.sendTwoFactorOTP({
          user: { id: "user", email: "current@example.com" },
          otp: "482913",
        });
        yield* authNotificationEffects.sendEmailOTP({
          email: "new@example.com",
          otp: "105274",
          type: "change-email",
        });
      }).pipe(Effect.provideService(WebsiteMailer, mailer));
      const [twoFactor, changeEmail] = submitted;
      assert.ok(twoFactor && changeEmail);
      assert.equal(twoFactor.subject, "Your two-factor code for SoulFire");
      const twoFactorHtml = yield* Effect.promise(() =>
        render(twoFactor.react),
      );
      assert.match(twoFactorHtml, /Your SoulFire two-factor code is 482913/u);
      assert.match(twoFactor.text, /482913/u);
      assert.match(twoFactor.text, /someone else might know your password/u);
      assert.doesNotMatch(twoFactor.text, /two-factor code is/u);
      assert.doesNotMatch(
        twoFactor.text,
        /typed your email address by mistake/u,
      );
      assert.equal(changeEmail.to, "new@example.com");
      assert.match(
        changeEmail.text,
        /make new@example\.com the new email address of your SoulFire account/u,
      );
    }),
);

effectTest(
  "email submission is never retried and finishes before cancellation returns",
  () =>
    Effect.gen(function* () {
      let calls = 0;
      const response = yield* Deferred.make<{ data: null; error: null }>();
      const started = yield* Deferred.make<undefined>();
      const mailer = makeWebsiteMailer(() => {
        calls++;
        return Deferred.succeed(started, undefined).pipe(
          Effect.andThen(Deferred.await(response)),
        );
      });
      let settled = false;
      const fiber = yield* Effect.forkChild(
        mailer
          .send({
            from: "from",
            to: "to",
            replyTo: "reply",
            subject: "subject",
            react: createElement("div", null, "Message"),
          })
          .pipe(
            Effect.onExit(() =>
              Effect.sync(() => {
                settled = true;
              }),
            ),
          ),
        { startImmediately: true },
      );
      yield* Deferred.await(started);
      const cancellation = yield* Effect.forkChild(Fiber.interrupt(fiber), {
        startImmediately: true,
      });
      yield* Effect.yieldNow;
      assert.equal(settled, false);
      yield* Deferred.succeed(response, { data: null, error: null });
      yield* Fiber.join(cancellation);
      assert.equal(calls, 1);
    }),
);

effectTest(
  "public failures preserve messages while excluding provider credentials and typed fields",
  () =>
    Effect.gen(function* () {
      const internal = EmailDeliveryError.make({
        reason: "transport",
        cause: new Error("private API key"),
      });
      const error = yield* rejection(() =>
        internal.pipe(Effect.fail, runWebsiteEffect),
      );
      assert.ok(error instanceof Error);
      assert.equal(error.message, "Failed to send email");
      const properties = yield* encodeJsonEffect(
        Object.getOwnPropertyDescriptors(error),
      );
      assert.equal(properties.includes("private API key"), false);
      assert.equal(structuredClone(error).cause, undefined);
      assert.ok(internal.cause instanceof Error);
    }),
);

effectTest("an unreviewable item keeps its public message", () =>
  assertFails(
    Effect.promise(() =>
      UnreviewableItemError.make({}).pipe(Effect.fail, runWebsiteEffect),
    ),
    { message: "This item cannot be reviewed." },
  ),
);

effectTest("a database failure reaches callers as a generic error", () =>
  assertFails(
    Effect.promise(() =>
      DatabaseError.make({
        operation: "Users.find",
        cause: new Error("D1_ERROR: no such column: secret"),
      }).pipe(Effect.fail, runWebsiteEffect),
    ),
    { message: "Request failed" },
  ),
);

effectTest(
  "defects and typed failures without a message reach callers as a generic error",
  () =>
    Effect.gen(function* () {
      yield* assertFails(
        Effect.promise(() =>
          runWebsiteEffect(
            Effect.promise(() =>
              failTestPromise(new Error("D1_ERROR: no such column: secret")),
            ),
          ),
        ),
        { message: "Request failed" },
      );
      yield* assertFails(
        Effect.promise(() =>
          ExternalRequestError.make({
            url: "https://example.com",
            reason: "status",
            status: 500,
            retryable: false,
          }).pipe(Effect.fail, runWebsiteEffect),
        ),
        { message: "Request failed" },
      );
    }),
);

effectTest("typed failures log as warnings and defects log as errors", () =>
  Effect.gen(function* () {
    const logged: string[] = [];
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        mock.method(console, "log", (...args: unknown[]) => {
          logged.push(
            args
              .map((value) =>
                typeof value === "string" ? value : inspect(value),
              )
              .join(" "),
          );
        }),
      ),
      (log) =>
        Effect.sync(() => {
          log.mock.restore();
        }),
    );
    yield* rejection(() =>
      withRequestId("test-correlation", () =>
        EmailDeliveryError.make({
          reason: "rejected",
          cause: {
            message: "private-marker",
            headers: { authorization: "Bearer private-marker" },
            stack: "private-marker",
          },
        }).pipe(Effect.fail, runWebsiteEffect),
      ),
    );
    yield* rejection(() =>
      runWebsiteEffect(Effect.sync(() => decodeURIComponent("%"))),
    );
    const levels = logged
      .filter((line) => line.includes("Website effect failed"))
      .map((line) => /\b(DEBUG|INFO|WARN|ERROR|FATAL)\b/u.exec(line)?.[1]);
    assert.deepEqual(levels, ["WARN", "ERROR"]);
    assert.ok(logged.some((line) => line.includes("test-correlation")));
    assert.ok(logged.every((line) => !line.includes("private-marker")));
  }),
);

effectTest(
  "an executing review statement settles before cancellation returns",
  () =>
    Effect.gen(function* () {
      const started = yield* Deferred.make<undefined>();
      const statement = yield* Deferred.make<undefined>();
      const runPromise = yield* runInTest();
      let settled = false;
      const fiber = yield* Effect.forkChild(
        query("publish-review", () =>
          started.pipe(
            Deferred.succeed(undefined),
            Effect.andThen(Deferred.await(statement)),
            runPromise,
          ),
        ).pipe(
          Effect.provideService(
            Database,
            makeDatabase({ primary: db, reviews: reviewDb }),
          ),
          Effect.onExit(() =>
            Effect.sync(() => {
              settled = true;
            }),
          ),
        ),
        { startImmediately: true },
      );
      yield* Deferred.await(started);
      const cancellation = yield* Effect.forkChild(Fiber.interrupt(fiber), {
        startImmediately: true,
      });
      yield* Effect.yieldNow;
      assert.equal(settled, false);
      yield* Deferred.succeed(statement, undefined);
      yield* Fiber.join(cancellation);
      assert.equal(settled, true);
    }),
);

effectTest(
  "email rejection and lost acknowledgements produce one submission each",
  () =>
    Effect.gen(function* () {
      let calls = 0;
      const mailer = makeWebsiteMailer(() => {
        if (++calls === 1)
          return Effect.succeed({
            error: { message: "private provider body" },
          });
        return Effect.fail(
          ExternalRequestError.make({
            url: "https://api.resend.com/emails",
            reason: "transport",
            retryable: false,
          }),
        );
      });
      const message: WebsiteEmail = {
        from: "from",
        to: "to",
        replyTo: "reply",
        subject: "subject",
        react: createElement("div", null, "Message"),
      };
      yield* assertFails(mailer.send(message), {
        reason: "rejected",
      });
      assert.equal(calls, 1);
      yield* assertFails(mailer.send(message), {
        reason: "transport",
      });
      assert.equal(calls, 2);
    }),
);
