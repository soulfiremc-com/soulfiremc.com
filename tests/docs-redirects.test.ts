import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { docsRedirects } from "@/lib/docs/redirects";

const DOCS_ROOT = "content/docs/(main)";

// Folder groups like "(integrations)" do not appear in page URLs.
const pageUrls = new Set(
  readdirSync(DOCS_ROOT, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.mdx?$/u.test(file))
    .map((file) =>
      `/docs/${file}`
        .replaceAll(/\([^)]*\)\//gu, "")
        .replace(/(\/index)?\.mdx?$/u, "")
        .replace(/\/$/u, ""),
    ),
);

void test("every docs redirect leads to an existing page", () => {
  for (const [from, destination] of docsRedirects) {
    assert.ok(pageUrls.has(destination), `${from} -> ${destination}`);
  }
});

void test("the renamed plugin reference keeps its old link", () => {
  assert.equal(
    docsRedirects.get("reference/plugins"),
    "/docs/reference/built-in-plugins",
  );
});
