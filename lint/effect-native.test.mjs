import { test } from "node:test";
import assert from "node:assert/strict";
import plugin from "./effect-native.mjs";

test("the chain rule reports returned and computed Promise calls and leaves Effect.catch alone", () => {
  let reports = 0;
  const visitor = plugin.rules["no-promise-chain"].create({
    report: () => {
      reports++;
    },
  });
  // The call visitor sees the same member whether it is returned or assigned.
  visitor.CallExpression({
    callee: {
      type: "MemberExpression",
      object: { type: "Identifier", name: "Effect" },
      property: { name: "catch" },
    },
  });
  assert.equal(reports, 0);
  visitor.CallExpression({
    callee: {
      type: "MemberExpression",
      object: { type: "Identifier", name: "pending" },
      property: { name: "catch" },
    },
  });
  visitor.CallExpression({
    callee: {
      type: "MemberExpression",
      object: { type: "CallExpression" },
      property: { name: "then" },
    },
  });
  visitor.CallExpression({
    callee: {
      type: "MemberExpression",
      computed: true,
      property: { value: "finally" },
    },
  });
  assert.equal(reports, 3);
});
