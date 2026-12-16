import assert from "node:assert/strict";
import { Cause, Effect, Exit, Fiber, Latch, Option, Schema } from "effect";
import { HttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { createElement } from "react";
import { ExternalRequestError } from "@/lib/backend-http";
import { makeWebsiteMailer, submitToResend } from "@/lib/resend";
import { decodeJsonRecordEffect } from "./support/json";
import { failTestPromise, effectTest } from "./effect-test";
import { assertFails } from "./support/effect";
import {
  mockFetchScoped,
  requestBodyText,
  mockHttpClient,
} from "./support/http";
import { runInTest } from "./support/run-in-test";

// Submits through the test's HTTP client, like the production Resend mailer.
const makeMailer = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;
  return makeWebsiteMailer((submission) =>
    submitToResend(submission).pipe(
      Effect.provideService(HttpClient.HttpClient, client),
    ),
  );
});

const email = {
  from: "SoulFire <auth@transactional.soulfiremc.com>",
  to: "player@example.com",
  replyTo: "support@soulfiremc.com",
  subject: "Verify your email",
  react: createElement("p", null, "Your code is 123456"),
};

effectTest(
  "emails are posted to Resend once with HTML, text, and reply-to",
  () =>
    Effect.gen(function* () {
      const fetchMock = yield* mockFetchScoped(() =>
        Promise.resolve(Response.json({ id: "email-1" })),
      );
      const mailer = yield* makeMailer;
      yield* mailer.send(email);
      assert.equal(fetchMock.mock.callCount(), 1);
      const [url, init = {}] = fetchMock.mock.calls[0]?.arguments ?? [];
      assert.equal(url, "https://api.resend.com/emails");
      assert.ok(init.signal instanceof AbortSignal);
      assert.equal(
        new Headers(init.headers).get("content-type"),
        "application/json",
      );
      const body = yield* decodeJsonRecordEffect(requestBodyText(init));
      assert.equal(body["reply_to"], email.replyTo);
      assert.match(String(body["html"]), /123456/u);
      assert.match(String(body["text"]), /123456/u);
    }),
  { layer: mockHttpClient },
);

effectTest(
  "a Resend rejection and a transport failure both fail without a retry",
  () =>
    Effect.gen(function* () {
      const mailer = yield* makeMailer;
      const rejected = yield* mockFetchScoped(() =>
        Promise.resolve(Response.json({ message: "invalid" }, { status: 422 })),
      );
      yield* assertFails(mailer.send(email), {
        _tag: "EmailDeliveryError",
        reason: "rejected",
      });
      assert.equal(rejected.mock.callCount(), 1);

      const offline = yield* mockFetchScoped(() =>
        failTestPromise(new TypeError("network down")),
      );
      yield* assertFails(mailer.send(email), {
        _tag: "EmailDeliveryError",
        reason: "transport",
      });
      assert.equal(offline.mock.callCount(), 1);
    }),
  { layer: mockHttpClient },
);

effectTest(
  "a template that fails to render is a prepare failure and is never submitted",
  () =>
    Effect.gen(function* () {
      const fetchMock = yield* mockFetchScoped(() =>
        Promise.resolve(Response.json({ id: "email-1" })),
      );
      // Fails only on the second render, so either the HTML or the plain-text
      // render can be the one that fails.
      const mailer = yield* makeMailer;
      let renders = 0;
      function FlakyTemplate() {
        renders++;
        // A void element with children is invalid in server-rendered email.
        if (renders > 1) return createElement("img", null, "Invalid child");
        return createElement("p", null, "Hello");
      }
      yield* assertFails(
        mailer.send({
          ...email,
          react: createElement(FlakyTemplate),
        }),
        { _tag: "EmailDeliveryError", reason: "prepare" },
      );
      assert.ok(renders >= 2);
      assert.equal(fetchMock.mock.callCount(), 0);
    }),
  { layer: mockHttpClient },
);

effectTest(
  "a hung submission still ends at the Resend deadline",
  () =>
    Effect.gen(function* () {
      const mailer = yield* makeMailer;
      const requested = yield* Latch.make();
      const runPromise = yield* runInTest();
      let signal: AbortSignal | null | undefined;
      yield* mockFetchScoped((_url, init) => {
        signal = init.signal;

        // The request never answers, so only the mailer's deadline ends it.
        return requested.open.pipe(Effect.andThen(Effect.never), runPromise);
      });
      const fiber = yield* mailer.send(email).pipe(Effect.forkChild);
      yield* requested.await;
      // The submission is uninterruptible, but its own deadline still applies.
      yield* TestClock.adjust("15 seconds");
      const exit = yield* Fiber.await(fiber);
      assert.ok(Exit.isFailure(exit));
      const found = Cause.findErrorOption(exit.cause);
      assert.ok(Option.isSome(found));
      const error = found.value;
      assert.equal(error.reason, "transport");
      assert.ok(Schema.is(ExternalRequestError)(error.cause));
      assert.equal(error.cause.reason, "timeout");
      assert.equal(signal?.aborted, true);
    }),
  { layer: mockHttpClient, testServices: true },
);
