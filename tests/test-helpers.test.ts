import { SecureRandom } from "effect/crypto";
import assert from "node:assert/strict";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Clock, Effect, Fiber, FileSystem, Path } from "effect";
import { failTestPromise, effectTest } from "./effect-test";
import { assertFails, rejection } from "./support/effect";
import { readJsonRecord, readText } from "./support/files";
import { encodeJsonEffect } from "./support/json";
import { randomUuid } from "./support/random";
import { mockTimers, tick } from "./support/timers";

effectTest("mockTimers fires timers only when tick reaches them", () =>
  Effect.gen(function* () {
    yield* mockTimers({ apis: ["setTimeout", "Date"], now: 1000 });
    // Effect.sleep waits on setTimeout, and the default clock reads Date.
    const sleeper = yield* Effect.forkChild(
      Effect.sleep("500 millis").pipe(Effect.andThen(Clock.currentTimeMillis)),
      { startImmediately: true },
    );
    const start = yield* Clock.currentTimeMillis;
    assert.equal(start, 1000);
    yield* tick(499);
    let wokeEarly = false;
    const detach = sleeper.addObserver(() => {
      wokeEarly = true;
    });
    detach();
    assert.equal(wokeEarly, false);
    yield* tick(1);
    const woke = yield* Fiber.join(sleeper);
    assert.equal(woke, 1500);
  }),
);

effectTest("mockTimers restores the real timers when its scope closes", () =>
  Effect.gen(function* () {
    yield* Effect.scoped(mockTimers({ apis: ["setTimeout", "Date"], now: 0 }));
    const now = yield* Clock.currentTimeMillis;
    assert.ok(now > 0);
    // This sleep only ends on the real setTimeout.
    yield* Effect.sleep("1 millis");
  }),
);

effectTest("rejection gives the error a Promise rejects with", () =>
  Effect.gen(function* () {
    const failure = new Error("offline");
    const error = yield* rejection(() => failTestPromise(failure));
    assert.equal(error, failure);
  }),
);

effectTest("rejection fails when the Promise resolves", () =>
  assertFails(
    rejection(() => Promise.resolve("value")),
    {
      message: "Missing expected rejection.",
    },
  ),
);

effectTest("encodeJsonEffect writes the same text as JSON.stringify", () =>
  Effect.gen(function* () {
    const text = yield* encodeJsonEffect({
      a: [1, "x"],
      b: undefined,
      c: null,
    });
    assert.equal(text, '{"a":[1,"x"],"c":null}');
  }),
);

effectTest(
  "readText and readJsonRecord read files and reject JSON that is not an object",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* fs.makeTempDirectoryScoped();
      const object = path.join(directory, "object.json");
      const list = path.join(directory, "list.json");
      yield* fs.writeFileString(object, '{"title":"Docs"}');
      yield* fs.writeFileString(list, "[1]");
      const text = yield* readText(object);
      assert.equal(text, '{"title":"Docs"}');
      const record = yield* readJsonRecord(object);
      assert.deepEqual(record, { title: "Docs" });
      yield* assertFails(readJsonRecord(list));
    }),
  { layer: NodeServices.layer },
);

effectTest(
  "randomUuid gives a different version 4 UUID each time",
  () =>
    Effect.gen(function* () {
      const first = yield* randomUuid;
      const second = yield* randomUuid;
      assert.match(
        first,
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
      );
      assert.notEqual(first, second);
    }),
  { layer: SecureRandom.layerWebCrypto },
);
