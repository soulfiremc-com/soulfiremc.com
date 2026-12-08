import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// These numbers may only go down. When you remove an exception, lower the
// matching number here. See AGENTS.md, UI lint policy.
const baseline = {
  overrideFiles: 1,
  contractClasses: 36,
  contractCategories: 0,
  arbitraryValueAllows: 3,
  rawColorAllows: 25,
  disableComments: 17,
};

const categories = new Set([
  "color",
  "typography",
  "spacing",
  "shape",
  "effects",
  "motion",
]);
const root = join(import.meta.dirname, "..");

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? Array.from<unknown>(value) : [];
}

function strings(value: unknown): string[] {
  return list(value).filter((item) => typeof item === "string");
}

function ruleOptions(rules: Record<string, unknown>, name: string) {
  return record(list(rules[name])[1]);
}

function readConfig(): Record<string, unknown> {
  const text = readFileSync(join(root, ".oxlintrc.json"), "utf8");
  // The config only uses whole-line comments.
  const json: unknown = JSON.parse(text.replaceAll(/^\s*\/\/.*$/gmu, ""));
  return record(json);
}

function countDisableComments(directory: string): number {
  let count = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      count += countDisableComments(path);
    } else if (/\.(?:ts|tsx)$/u.test(entry.name)) {
      const matches = readFileSync(path, "utf8").match(
        /oxlint-disable\S*\s+(?:shadcn\/|better-tailwindcss\/no-restricted-classes)/gu,
      );
      count += matches?.length ?? 0;
    }
  }
  return count;
}

function measure() {
  const config = readConfig();
  const rules = record(config["rules"]);
  const contracts = list(ruleOptions(rules, "shadcn/no-restyle")["contracts"]);
  const allows = contracts.flatMap((contract) =>
    strings(record(contract)["allow"]).filter((entry) => entry !== "layout"),
  );
  const overrideFiles = list(config["overrides"])
    .map((override) => record(override))
    .filter((override) =>
      Object.entries(record(override["rules"])).some(
        ([name, level]) => name.startsWith("shadcn/") && level === "off",
      ),
    )
    .reduce((total, override) => total + strings(override["files"]).length, 0);

  return {
    overrideFiles,
    contractClasses: allows.filter((entry) => !categories.has(entry)).length,
    contractCategories: allows.filter((entry) => categories.has(entry)).length,
    arbitraryValueAllows: strings(
      ruleOptions(rules, "shadcn/no-arbitrary-values")["allow"],
    ).filter((entry) => entry !== "layout").length,
    rawColorAllows: strings(ruleOptions(rules, "shadcn/no-raw-colors")["allow"])
      .length,
    disableComments: countDisableComments(join(root, "src")),
  };
}

test("shadcn lint exceptions do not grow", () => {
  const actual = measure();
  const problems = Object.entries(baseline).flatMap(([key, limit]) => {
    const value = Object.entries(actual).find(([name]) => name === key)?.[1];
    if (value === undefined) return [`${key} has no measurement.`];
    if (value > limit) {
      return [
        `${key} grew from ${limit} to ${value}. Use a component variant or theme token instead of a new exception.`,
      ];
    }
    if (value < limit) {
      return [
        `${key} dropped from ${limit} to ${value}. Lower the baseline in this test to lock it in.`,
      ];
    }
    return [];
  });
  assert.deepEqual(problems, []);
});

test("no-restyle denies arbitrary variants and important everywhere", () => {
  const rules = record(readConfig()["rules"]);
  const options = ruleOptions(rules, "shadcn/no-restyle");
  assert.deepEqual(strings(options["deny"]), [
    "[*:*",
    "*-[*:*",
    "*:[*]:*",
    "*:*!",
  ]);
  // A contract with its own deny list would replace the shared one.
  for (const contract of list(options["contracts"])) {
    assert.equal(record(contract)["deny"], undefined);
  }
});
