import assert from "node:assert/strict";
import { Effect, Result } from "effect";
import { sendModeration } from "@/lib/moderation-request";
import { effectTest, failTestPromise } from "./effect-test";
import { assertFails } from "./support/effect";

effectTest(
  "moderation transport failures preserve their cause separately from rejected decisions",
  () =>
    Effect.gen(function* () {
      const cause = new Error("offline");
      const result = yield* Effect.result(
        sendModeration(() => failTestPromise(cause)),
      );
      assert.ok(Result.isFailure(result));
      assert.equal(result.failure._tag, "ModerationTransportError");
      assert.equal(result.failure.cause, cause);
      yield* assertFails(
        sendModeration(() => Promise.resolve({ ok: false, error: "stale" })),
        { _tag: "ModerationStaleError" },
      );
      yield* assertFails(
        sendModeration(() =>
          Promise.resolve({ ok: false, error: "unauthorized" }),
        ),
        { _tag: "ModerationAccessError" },
      );
      yield* sendModeration(() => Promise.resolve({ ok: true }));
    }),
);
