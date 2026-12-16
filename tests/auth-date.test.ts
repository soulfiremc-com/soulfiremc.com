import assert from "node:assert/strict";
import test from "node:test";
import { authTimestamp, formatAuthDate } from "@/lib/auth-date";
import { DateTime } from "effect";
import { fixtureTime } from "./support/defined";

test("auth dates sort API text and Date values by the same instant", () => {
  const iso = "2026-01-01T00:30:00+01:00";
  const date = DateTime.toDateUtc(fixtureTime(iso));
  assert.equal(authTimestamp(iso), Date.UTC(2025, 11, 31, 23, 30));
  assert.equal(authTimestamp(date), authTimestamp(iso));
  assert.equal(
    formatAuthDate(date, { locale: "en", dateStyle: "medium" }),
    date.toLocaleDateString("en", { dateStyle: "medium" }),
  );
});

test("invalid auth dates have no sort value and render a placeholder", () => {
  assert.equal(authTimestamp("invalid"), undefined);
  assert.equal(formatAuthDate("invalid"), "–");
});
