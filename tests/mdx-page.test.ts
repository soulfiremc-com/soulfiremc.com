import assert from "node:assert/strict";
import { test } from "node:test";
import { requireMdxPage } from "@/lib/mdx-page";

await test("MDX lookup preserves the client module without loading it", () => {
  const page = { body: () => assert.fail(), load: () => assert.fail() };
  assert.equal(requireMdxPage(page, "docs page", "index.mdx"), page);
});

await test("missing modules identify the affected collection and path at render time", () => {
  assert.throws(() => requireMdxPage(null, "blog post", "intro.mdx"), {
    message: "Unknown blog post: intro.mdx",
  });
  assert.throws(
    () => {
      requireMdxPage(undefined, "docs page", "setup/index.mdx");
    },
    {
      message: "Unknown docs page: setup/index.mdx",
    },
  );
});
