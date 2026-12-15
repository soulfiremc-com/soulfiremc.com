import { strict as assert } from "node:assert";
import { Effect } from "effect";
import {
  preloadDocsContentForHydration,
  setDocsContentPreloader,
} from "../src/lib/docs/hydration";
import { effectTest } from "./effect-test";

function rootWithPath(path: string | null) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double implements only the members this test uses
  return {
    querySelector: (selector: string) => {
      assert.equal(selector, "[data-docs-content-path]");
      return path === null ? null : { getAttribute: () => path };
    },
  } as unknown as ParentNode;
}

/** Runs the hydration preload, which returns a Promise. */
const preload = (path: string | null) =>
  Effect.promise(() => preloadDocsContentForHydration(rootWithPath(path)));

effectTest("hydration preloads the server-rendered docs page", () =>
  Effect.gen(function* () {
    const loaded: string[] = [];
    setDocsContentPreloader((path) => Promise.resolve(loaded.push(path)));

    yield* preload("how-to/commands.mdx");
    yield* preload(null);

    assert.deepEqual(loaded, ["how-to/commands.mdx"]);
  }),
);

effectTest("a failed preload does not block hydration", () => {
  setDocsContentPreloader(() => Promise.reject(new Error("chunk failed")));
  return preload("start-here/index.mdx");
});
