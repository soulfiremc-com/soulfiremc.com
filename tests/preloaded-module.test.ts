import assert from "node:assert/strict";
import { Effect } from "effect";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { preloadedModule } from "@/lib/preloaded-module";
import { failTestPromise, effectTest } from "./effect-test";
import { assertFails } from "./support/effect";

effectTest(
  "auth page hydration reads a shared preload without suspending",
  () =>
    Effect.gen(function* () {
      let calls = 0;
      const ui = preloadedModule(() => {
        calls++;
        return Promise.resolve({ title: "Sign in" });
      });
      function Page() {
        return createElement("h1", null, ui.useModule().title);
      }
      const [first, second] = yield* Effect.all([ui.preload, ui.preload], {
        concurrency: "unbounded",
      });
      assert.equal(first, second);
      assert.equal(renderToString(createElement(Page)), "<h1>Sign in</h1>");
      assert.equal(calls, 1);
    }),
);

effectTest("a failed chunk load can retry on the next visit", () =>
  Effect.gen(function* () {
    let calls = 0;
    const error = new Error("Missing chunk");
    const ui = preloadedModule(() => {
      calls++;
      return calls === 1
        ? failTestPromise(error)
        : Promise.resolve({ title: "Settings" });
    });
    yield* assertFails(ui.preload, { _tag: "RouteLoadError", cause: error });
    const retry = yield* ui.preload;
    assert.equal(retry.title, "Settings");
    assert.equal(calls, 2);
  }),
);
