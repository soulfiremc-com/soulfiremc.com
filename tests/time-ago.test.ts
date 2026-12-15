import assert from "node:assert/strict";
import { test } from "node:test";
import { Effect } from "effect";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { CustomTimeAgo } from "../src/components/time-ago";
import { effectTest } from "./effect-test";
import { withEnv } from "./support/env";

const renderIn = (timeZone: string) =>
  withEnv("TZ", timeZone).pipe(
    Effect.andThen(
      Effect.sync(() =>
        renderToString(
          createElement(CustomTimeAgo, { date: "2026-11-02T00:30:00Z" }),
        ),
      ),
    ),
    Effect.scoped,
  );

effectTest(
  "review dates have the same initial text in server and browser time zones",
  () =>
    Effect.gen(function* () {
      const serverHtml = yield* renderIn("UTC");
      for (const timeZone of [
        "America/Los_Angeles",
        "Europe/Berlin",
        "Asia/Tokyo",
      ]) {
        const browserHtml = yield* renderIn(timeZone);
        assert.equal(browserHtml, serverHtml);
      }
      assert.ok(serverHtml.includes('dateTime="2026-11-02T00:30:00.000Z"'));
    }),
);

test("invalid review dates do not render a broken time element", () => {
  assert.equal(
    renderToString(createElement(CustomTimeAgo, { date: "invalid" })),
    "",
  );
});
