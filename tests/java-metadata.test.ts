import { Result, Record as EffectRecord } from "effect";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { defined } from "./support/defined";
import {
  builderCalls,
  parsePort,
  splitArguments,
} from "../scripts/lib/java-metadata";

function success<A, E>(result: Result.Result<A, E>) {
  assert.ok(Result.isSuccess(result));
  return result.success;
}

test("metadata DSL preserves nested generic expressions and quoted punctuation", () => {
  const expression = String.raw`"items", "Items (a, b)", TypeDescriptor.map(TypeDescriptor.simple(PortType.STRING), TypeDescriptor.list(TypeDescriptor.typeVar("T"))), "A \"quoted\" description"`;
  const args = success(splitArguments(expression));
  assert.equal(args.length, 4);
  const port = success(
    parsePort(`PortDefinition.genericInput(${expression})`, {}),
  );
  assert.equal(port.type, "map<string, list<T>>");
  assert.equal(port.required, true);
  assert.equal(port.description, 'A "quoted" description');
});

test("builder scanning ignores parentheses and commas inside escaped strings", () => {
  const calls = success(
    builderCalls(
      String.raw`.description("Comma, bracket ) and \"quote\"").addInputs(PortDefinition.execIn()).isTrigger(true)`,
    ),
  );
  assert.equal(calls.length, 3);
  assert.equal(defined(calls[1]).args.length, 1);
  assert.ok(
    Result.isFailure(builderCalls('.description("unfinished") .futureField(')),
  );
});

test("port defaults distinguish JSON empty strings from an absent metadata default", () => {
  const explicit = success(
    parsePort(
      String.raw`PortDefinition.inputWithDefault("value", "Value", PortType.STRING, "\"\"", "Text")`,
      {},
    ),
  );
  const absent = success(
    parsePort(
      'PortDefinition.inputWithDefault("value", "Value", PortType.STRING, "", "Text")',
      {},
    ),
  );
  assert.equal(explicit.defaultValue, "");
  assert.equal(
    EffectRecord.has<string, unknown>(absent, "defaultValue"),
    false,
  );
  assert.equal(absent.required, false);
  assert.equal(
    success(
      parsePort(
        'PortDefinition.output(StandardPorts.exec("case0"), "Case", PortType.EXEC, "Branch")',
        {},
      ),
    ).id,
    "exec_case0",
  );
  assert.ok(Result.isFailure(parsePort('PortDefinition.unknown("x")', {})));
  assert.ok(
    Result.isFailure(
      parsePort(
        'PortDefinition.output(StandardPorts.MISSING, "Case", PortType.EXEC, "Branch")',
        {},
      ),
    ),
  );
});
