import { fixtureTime } from "./support/defined";
import assert from "node:assert/strict";
import test from "node:test";
import { DateTime, Effect } from "effect";
import { parseCalculatorNumber } from "@/components/mdx/donut-calculator-format";
import { formatBlogDate, formatBlogDateIso } from "@/lib/blog-date";
import { pickRelatedPosts } from "@/lib/blog-related";
import { effectTest } from "./effect-test";
import { withEnv } from "./support/env";

test("malformed front matter omits the date and its machine-readable timestamp", () => {
  assert.equal(formatBlogDate("not-a-date"), "");
  assert.equal(formatBlogDateIso("not-a-date"), undefined);
});

// Parsed outside the Effect body: the fixture is a fixed instant.
const frontMatterDate = DateTime.toDateUtc(fixtureTime("2026-02-24"));

effectTest(
  "formatBlogDate keeps the front-matter calendar day in every time zone",
  () =>
    Effect.gen(function* () {
      for (const zone of ["America/Los_Angeles", "UTC", "Pacific/Kiritimati"]) {
        yield* withEnv("TZ", zone).pipe(
          Effect.andThen(
            Effect.sync(() => {
              assert.equal(
                formatBlogDate("2026-02-24T00:00:00.000Z"),
                "Feb 24, 2026",
              );
              assert.equal(formatBlogDate(frontMatterDate), "Feb 24, 2026");
            }),
          ),
          Effect.scoped,
        );
      }
    }),
);

void test("parseCalculatorNumber lets users clear and retype fields", () => {
  const bots = { min: 1, max: 1000, fallback: 1 };
  assert.equal(parseCalculatorNumber("", bots), 1);
  assert.equal(parseCalculatorNumber("25", bots), 25);
  assert.equal(parseCalculatorNumber("0", bots), 1);
  assert.equal(parseCalculatorNumber("5000", bots), 1000);

  const ratio = { min: 0, max: 1, fallback: 0 };
  assert.equal(parseCalculatorNumber("0.", ratio), 0);
  assert.equal(parseCalculatorNumber("0.07", ratio), 0.07);
  assert.equal(parseCalculatorNumber("-3", ratio), 0);
});

function post(slug: string, tags: string[]) {
  return { slug, tags };
}

void test("pickRelatedPosts ranks posts by shared tags before recency", () => {
  const ddos = post("ddos", ["minecraft", "security", "ddos-protection"]);
  // Newest first, as getAllBlogPostSummaries returns them.
  const candidates = [
    post("donut", ["minecraft", "economy"]),
    ddos,
    post("chatbot", ["minecraft", "ai"]),
    post("auth", ["minecraft", "security"]),
    post("cooking", ["food"]),
    post("multi-version", ["minecraft", "viaversion"]),
    post("anti-bot", ["minecraft", "security", "ddos-protection"]),
  ];

  assert.deepEqual(
    pickRelatedPosts(ddos, candidates).map((related) => related.slug),
    ["anti-bot", "auth", "donut"],
  );
  assert.deepEqual(pickRelatedPosts(post("untagged", []), candidates), []);
});

void test("pickRelatedPosts ignores a tag that every other post has", () => {
  const stress = post("stress", ["minecraft", "performance"]);
  const candidates = [
    post("donut", ["minecraft", "economy"]),
    post("pre-launch", ["minecraft", "performance"]),
    stress,
    post("auth", ["minecraft", "security"]),
  ];

  assert.deepEqual(
    pickRelatedPosts(stress, candidates).map((related) => related.slug),
    ["pre-launch"],
  );
});
