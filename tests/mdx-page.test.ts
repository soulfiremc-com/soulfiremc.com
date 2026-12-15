import assert from "node:assert/strict";
import { test } from "node:test";
import { Effect } from "effect";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { mdxCollection } from "@/lib/mdx-page";
import { effectTest } from "./effect-test";
import { assertFails } from "./support/effect";

effectTest(
  "preloading warms exactly the MDX module that renders on the server",
  () =>
    Effect.gen(function* () {
      const loaded: string[] = [];
      const page = {
        title: "Setup",
        preload: () => Promise.resolve(loaded.push("setup")),
      };
      const docs = mdxCollection("docs page", (path) =>
        path === "setup/index.mdx" ? page : undefined,
      );
      function Page() {
        const content = docs.usePage("setup/index.mdx");
        assert.equal(content, page);
        return createElement("h1", null, content.title);
      }
      yield* docs.preload("setup/index.mdx");
      assert.equal(renderToString(createElement(Page)), "<h1>Setup</h1>");
      assert.deepEqual(loaded, ["setup"]);
      yield* assertFails(docs.preload("missing.mdx"), {
        _tag: "UnknownMdxPage",
        message: "Unknown docs page: missing.mdx",
      });
    }),
);

await test("rendering without a preload identifies a missing blog post", () => {
  const posts = mdxCollection("blog post", () => null);
  function Page() {
    posts.usePage("intro.mdx");
    return null;
  }
  assert.throws(() => renderToString(createElement(Page)), {
    message: "Unknown blog post: intro.mdx",
  });
});
