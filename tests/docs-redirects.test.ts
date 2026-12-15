import assert from "node:assert/strict";
import test from "node:test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, FileSystem } from "effect";
import { docsRedirects } from "@/lib/docs/redirects";
import { effectTest } from "./effect-test";

const DOCS_ROOT = "content/docs/(main)";

// Folder groups like "(integrations)" do not appear in page URLs.
const pageUrls = FileSystem.FileSystem.pipe(
  Effect.flatMap((fs) => fs.readDirectory(DOCS_ROOT, { recursive: true })),
  Effect.map(
    (files) =>
      new Set(
        files
          .filter((file) => /\.mdx?$/u.test(file))
          .map((file) =>
            `/docs/${file}`
              .replaceAll(/\([^)]*\)\//gu, "")
              .replace(/(\/index)?\.mdx?$/u, "")
              .replace(/\/$/u, ""),
          ),
      ),
  ),
);

effectTest(
  "every docs redirect leads to an existing page",
  () =>
    Effect.gen(function* () {
      const pages = yield* pageUrls;
      for (const [from, destination] of docsRedirects) {
        assert.ok(pages.has(destination), `${from} -> ${destination}`);
      }
    }),
  { layer: NodeServices.layer },
);

void test("the renamed plugin reference keeps its old link", () => {
  assert.equal(
    docsRedirects.get("reference/plugins"),
    "/docs/reference/built-in-plugins",
  );
});
