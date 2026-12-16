import { DateTime, Option } from "effect";
import assert from "node:assert/strict";

/** Returns a value the test expects to exist, or fails with a clear message. */
export function defined<T>(
  value: T,
  message = "expected a value",
): NonNullable<T> {
  assert.ok(value !== undefined && value !== null, message);
  return value;
}

export function fixtureTime(input: string | number) {
  const time = DateTime.make(input);
  assert.ok(Option.isSome(time), "Invalid fixture timestamp");
  return time.value;
}
