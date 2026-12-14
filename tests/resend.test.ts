import assert from "node:assert/strict";
import { Cause, Effect, Exit, Fiber, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import { createElement } from "react";
import { ExternalRequestError } from "@/lib/backend-http";
import { makeWebsiteMailer, submitToResend } from "@/lib/resend";
import { decodeJsonRecord } from "./support/json";
import { effectTest } from "./effect-test";
import { assertFails } from "./support/effect";
import {
  mockFetchScoped,
  requestBodyText,
  mockHttpClient,
} from "./support/http";

const mailer = () =>
  makeWebsiteMailer((submission) =>
    submitToResend(submission).pipe(Effect.provide(mockHttpClient)),
  );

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
      yield* mailer().send(email);
      assert.equal(fetchMock.mock.callCount(), 1);
      const [url, init = {}] = fetchMock.mock.calls[0]?.arguments ?? [];
      assert.equal(url, "https://api.resend.com/emails");
      assert.ok(init.signal instanceof AbortSignal);
      assert.equal(
        new Headers(init.headers).get("content-type"),
        "application/json",
      );
      const body = decodeJsonRecord(requestBodyText(init));
      assert.equal(body["reply_to"], email.replyTo);
      assert.match(String(body["html"]), /123456/u);
      assert.match(String(body["text"]), /123456/u);
    }),
);

effectTest(
  "a Resend rejection and a transport failure both fail without a retry",
  () =>
    Effect.gen(function* () {
      const rejected = yield* mockFetchScoped(() =>
        Promise.resolve(Response.json({ message: "invalid" }, { status: 422 })),
      );
      yield* assertFails(mailer().send(email), {
        _tag: "EmailDeliveryError",
        reason: "rejected",
      });
      assert.equal(rejected.mock.callCount(), 1);

      const offline = yield* mockFetchScoped(() =>
        Promise.reject(new TypeError("network down")),
      );
      yield* assertFails(mailer().send(email), {
        _tag: "EmailDeliveryError",
        reason: "transport",
      });
      assert.equal(offline.mock.callCount(), 1);
    }),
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
      let renders = 0;
      function FlakyTemplate() {
        renders++;
        if (renders > 1) throw new Error("missing template data");
        return createElement("p", null, "Hello");
      }
      yield* assertFails(
        mailer().send({
          ...email,
          react: createElement(FlakyTemplate),
        }),
        { _tag: "EmailDeliveryError", reason: "prepare" },
      );
      assert.equal(fetchMock.mock.callCount(), 0);
    }),
);

effectTest(
  "a hung submission still ends at the Resend deadline",
  () =>
    Effect.gen(function* () {
      let started!: () => void;
      const requested = new Promise<void>((resolve) => {
        started = resolve;
      });
      let signal: AbortSignal | null | undefined;
      yield* mockFetchScoped((_url, init) => {
        signal = init.signal;
        started();
        return new Promise(() => {});
      });
      const fiber = yield* mailer().send(email).pipe(Effect.forkChild);
      yield* Effect.promise(() => requested);
      // The submission is uninterruptible, but its own deadline still applies.
      yield* TestClock.adjust("15 seconds");
      const exit = yield* Fiber.await(fiber);
      assert.ok(Exit.isFailure(exit));
      const error = exit.cause.pipe(Cause.findErrorOption, Option.getOrThrow);
      assert.equal(error.reason, "transport");
      assert.ok(Schema.is(ExternalRequestError)(error.cause));
      assert.equal(error.cause.reason, "timeout");
      assert.equal(signal?.aborted, true);
    }),
  { testServices: true },
);
