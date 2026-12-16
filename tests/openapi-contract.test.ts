import { Record as EffectRecord, Result } from "effect";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { referencedSchemas } from "../src/lib/docs/openapi-contract";

test("API text includes transitive recursive schemas exactly once", () => {
  const schemas = {
    Tree: {
      properties: {
        child: { $ref: "#/components/schemas/Tree" },
        value: { $ref: "#/components/schemas/Value" },
      },
    },
    Value: { properties: { owner: { $ref: "#/components/schemas/Tree" } } },
    Unused: { type: "boolean" },
  };
  const contract = { requestBody: { $ref: "#/components/schemas/Tree" } };
  const collected = referencedSchemas(contract, schemas);
  assert.ok(Result.isSuccess(collected));
  const result = collected.success;
  assert.deepEqual(EffectRecord.keys(result).toSorted(), ["Tree", "Value"]);
  assert.equal(result["Tree"], schemas.Tree);
  assert.equal(result["Value"], schemas.Value);
});

test("API schema references decode JSON pointers and reject missing local contracts", () => {
  const schema = { type: "string" };
  assert.deepEqual(
    referencedSchemas(
      { $ref: "#/components/schemas/path~1part~0name" },
      { "path/part~name": schema },
    ),
    Result.succeed({ "path/part~name": schema }),
  );
  const missing = referencedSchemas(
    { $ref: "#/components/schemas/missing" },
    {},
  );
  assert.ok(Result.isFailure(missing));
  assert.equal(missing.failure.message, "Missing OpenAPI schema: missing");
  const malformed = referencedSchemas({ $ref: "#/components/schemas/%XX" }, {});
  assert.ok(Result.isFailure(malformed));
  assert.equal(malformed.failure._tag, "SchemaError");
  assert.deepEqual(
    referencedSchemas({ $ref: "https://example.com/schema" }, {}),
    Result.succeed({}),
  );
});

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

test("schema traversal keeps array and object order without changing the contract", () => {
  const contract = Object.freeze([
    Object.freeze({ first: ref("B"), next: ref("A") }),
    ref("C"),
  ]);
  const result = referencedSchemas(contract, { A: {}, B: {}, C: {} });
  assert.ok(Result.isSuccess(result));
  assert.deepEqual(EffectRecord.keys(result.success), ["B", "A", "C"]);
});
