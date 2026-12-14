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
      assert.equal(yield* Fiber.join(pending), "token");
      const next = yield* Effect.forkChild(challenge.execute(widget), {
        startImmediately: true,
      });
      challenge.resolve("next-token");
      assert.equal(yield* Fiber.join(next), "next-token");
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
    assert.equal(yield* Fiber.join(pending), "original-token");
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
      assert.equal(yield* Fiber.join(next), "next-token");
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
    assert.equal(Exit.isFailure(yield* Fiber.await(fiber)), true);
    const next = yield* Effect.forkChild(challenge.execute(widget), {
      startImmediately: true,
    });
    challenge.resolve("after-cancellation");
    assert.equal(yield* Fiber.join(next), "after-cancellation");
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
      assert.equal(yield* challenge.execute(widget), "immediate-token");
      assert.equal(yield* challenge.execute(widget), "immediate-token");
    }),
);
