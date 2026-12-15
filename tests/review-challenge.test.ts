import assert from "node:assert/strict";
import { mock } from "bun:test";
import { Effect, Exit, Fiber } from "effect";
import { createReviewChallenge } from "@/lib/review-challenge";
import { effectTest } from "./effect-test";
import { assertFails } from "./support/effect";

effectTest(
  "review challenges reset and execute the widget, then resolve exactly once",
  () =>
    Effect.gen(function* () {
      const challenge = createReviewChallenge();
      const events: string[] = [];
      const widget = {
        reset() {
          events.push("reset");
        },
        execute() {
          events.push("execute");
        },
      };
      const pending = yield* Effect.forkChild(challenge.execute(widget), {
        startImmediately: true,
      });
      assert.deepEqual(events, ["reset", "execute"]);
      challenge.resolve("token");
      challenge.resolve("ignored");
      const token = yield* Fiber.join(pending);
      assert.equal(token, "token");
      const next = yield* Effect.forkChild(challenge.execute(widget), {
        startImmediately: true,
      });
      challenge.resolve("next-token");
      const nextToken = yield* Fiber.join(next);
      assert.equal(nextToken, "next-token");
    }),
);

effectTest("a second challenge cannot replace the active one", () =>
  Effect.gen(function* () {
    const challenge = createReviewChallenge();
    let calls = 0;
    const widget = {
      reset() {},
      execute() {
        calls++;
      },
    };
    const pending = yield* Effect.forkChild(challenge.execute(widget), {
      startImmediately: true,
    });
    yield* assertFails(challenge.execute(widget), /already verifying/u);
    assert.equal(calls, 1);
    challenge.resolve("original-token");
    const originalToken = yield* Fiber.join(pending);
    assert.equal(originalToken, "original-token");
  }),
);

effectTest(
  "widget errors and unmounts release the challenge without leaking to its successor",
  () =>
    Effect.gen(function* () {
      const challenge = createReviewChallenge();
      const widget = {
        reset() {},
        execute() {},
      };
      // The component can retain a widget handle after its iframe is gone.
      const handle = Proxy.revocable(widget, {});
      const reset = mock(() => {
        handle.proxy.reset();
      });
      const execute = mock(() => {
        handle.proxy.execute();
      });
      handle.revoke();
      const failure = yield* Effect.flip(challenge.execute({ reset, execute }));
      const attempt = reset.mock.results[0];
      assert.equal(attempt?.type, "throw");
      assert.ok(failure.cause instanceof TypeError);
      assert.equal(failure.cause, attempt.value);
      assert.equal(failure._tag, "ReviewChallengeError");
      assert.equal(execute.mock.calls.length, 0);
      const pending = yield* Effect.forkChild(challenge.execute(widget), {
        startImmediately: true,
      });
      challenge.reject("Cloudflare Turnstile was unloaded.");
      const next = yield* Effect.forkChild(challenge.execute(widget), {
        startImmediately: true,
      });
      yield* assertFails(Fiber.join(pending), /was unloaded/u);
      challenge.resolve("next-token");
      const nextToken = yield* Fiber.join(next);
      assert.equal(nextToken, "next-token");
    }),
);

effectTest("timeouts and interruption clean up pending challenges", () =>
  Effect.gen(function* () {
    const challenge = createReviewChallenge(20);
    const widget = {
      reset() {},
      execute() {},
    };
    yield* assertFails(challenge.execute(widget), /timed out/u);
    const fiber = yield* Effect.forkChild(challenge.execute(widget), {
      startImmediately: true,
    });
    yield* Fiber.interrupt(fiber);
    const cancelled = yield* Fiber.await(fiber);
    assert.equal(Exit.isFailure(cancelled), true);
    const next = yield* Effect.forkChild(challenge.execute(widget), {
      startImmediately: true,
    });
    challenge.resolve("after-cancellation");
    const nextToken = yield* Fiber.join(next);
    assert.equal(nextToken, "after-cancellation");
  }),
);

effectTest(
  "widgets can complete a challenge synchronously during execution",
  () =>
    Effect.gen(function* () {
      const challenge = createReviewChallenge();
      const widget = {
        reset() {},
        execute() {
          challenge.resolve("immediate-token");
        },
      };
      const firstToken = yield* challenge.execute(widget);
      assert.equal(firstToken, "immediate-token");
      const secondToken = yield* challenge.execute(widget);
      assert.equal(secondToken, "immediate-token");
    }),
);
