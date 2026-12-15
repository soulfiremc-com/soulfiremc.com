import assert from "node:assert/strict";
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
      const cause = new Error("Widget failed to initialize");
      yield* assertFails(
        challenge.execute({
          reset() {
            // oxlint-disable-next-line effect-native/no-throw -- This test double must throw synchronously to exercise the caller's recovery path.
            throw cause;
          },
          execute() {
            assert.fail();
          },
        }),
        {
          _tag: "ReviewChallengeError",
          cause,
        },
      );
      const widget = {
        reset() {},
        execute() {},
      };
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
