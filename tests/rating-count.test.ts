import assert from "node:assert/strict";
import test from "node:test";
import { ratingCountKey } from "@/lib/rating-count";
import { translate } from "@/lib/messages";

function label(locale: "en" | "pl" | "ru", count: number) {
  return translate(locale, ratingCountKey(locale, count), { count });
}

void test("rating counts use each locale's plural forms", () => {
  assert.equal(label("en", 1), "1 rating");
  assert.equal(label("en", 43), "43 ratings");
  assert.equal(label("pl", 3), "3 oceny");
  assert.equal(label("pl", 5), "5 ocen");
  assert.equal(label("ru", 21), "21 оценка");
  assert.equal(label("ru", 11), "11 оценок");
});
