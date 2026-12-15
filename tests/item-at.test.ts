import assert from "node:assert/strict";
import test from "node:test";
import { Result } from "effect";
import { itemAt } from "@/lib/item-at";

void test("itemAt returns items in range and rejects missing indexes", () => {
  assert.deepEqual(itemAt(["a", "b"], 1), Result.succeed("b"));
  assert.deepEqual(itemAt(new Float32Array([0, 2]), 0), Result.succeed(0));
  const missing = itemAt(["a"], 1);
  assert.ok(Result.isFailure(missing));
  assert.ok(missing.failure instanceof RangeError);
  assert.equal(missing.failure.message, "Index 1 is out of range for length 1");
  assert.ok(Result.isFailure(itemAt([], -1)));
});
