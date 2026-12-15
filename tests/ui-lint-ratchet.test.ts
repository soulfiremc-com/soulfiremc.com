import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, FileSystem, Path, Record as EffectRecord } from "effect";
import assert from "node:assert/strict";
import { test } from "node:test";
import { effectTest } from "./effect-test";
import { decodeJsonEffect } from "./support/json";

// These numbers may only go down. When you remove an exception, lower the
// matching number here. See AGENTS.md, UI lint policy.
const baseline = {
  overrideFiles: 1,
  contractClasses: 33,
  contractCategories: 0,
  arbitraryValueAllows: 0,
  rawColorAllows: 1,
  disableComments: 17,
  applyArbitraryValues: 0,
  applyRawColors: 0,
};

const categories = new Set([
  "color",
  "typography",
  "spacing",
  "shape",
  "effects",
  "motion",
]);

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? EffectRecord.fromEntries(EffectRecord.toEntries(value))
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

/** Resolves a path from the repository root. */
const fromRoot = (name: string) =>
  Path.Path.pipe(
    Effect.map((path) => path.join(import.meta.dirname, "..", name)),
  );

const readConfig = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const file = yield* fromRoot(".oxlintrc.json");
  const text = yield* fs.readFileString(file);
  // The config only uses whole-line comments.
  const json = yield* decodeJsonEffect(text.replaceAll(/^\s*\/\/.*$/gmu, ""));
  return record(json);
});

/** Reads every file under a directory whose name matches the pattern. */
const readFiles = (directory: string, pattern: RegExp) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const names = yield* fs.readDirectory(directory, { recursive: true });
    return yield* Effect.forEach(
      names.filter((name) => pattern.test(name)),
      (name) => fs.readFileString(path.join(directory, name)),
      { concurrency: "unbounded" },
    );
  });

const countDisableComments = (directory: string) =>
  readFiles(directory, /\.(?:ts|tsx)$/u).pipe(
    Effect.map((files) =>
      files.reduce(
        (count, text) =>
          count +
          (text.match(
            /oxlint-disable\S*\s+(?:shadcn\/|better-tailwindcss\/no-restricted-classes)/gu,
          )?.length ?? 0),
        0,
      ),
    ),
  );

// The shadcn rules cannot see classes inside CSS `@apply`, so count those here.
const palette =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const rawColor = new RegExp(
  `^-?[a-z-]+-(?:(?:${palette})-\\d+|black|white|\\[(?:#|rgba?\\(|hsla?\\(|oklch\\(|oklab\\(|color\\()[^\\]]*\\])(?:/\\S+)?$`,
  "u",
);

// Drops variants such as `hover:` and the important modifier.
function utility(token: string): string {
  let depth = 0;
  let start = 0;
  for (const [index, char] of Array.from(token).entries()) {
    if (char === "[" || char === "(") depth += 1;
    else if (char === "]" || char === ")") depth -= 1;
    else if (char === ":" && depth === 0) start = index + 1;
  }
  return token.slice(start).replaceAll(/^!|!$/gu, "");
}

function measureApply(css: string) {
  const classes = Array.from(css.matchAll(/@apply\s+([^;}]+)/gu))
    .flatMap((match) => (match[1] ?? "").trim().split(/\s+/u))
    .filter((token) => token !== "!important");
  return {
    applyArbitraryValues: classes.filter((token) => token.includes("[")).length,
    applyRawColors: classes.filter((token) => rawColor.test(utility(token)))
      .length,
  };
}

const measure = Effect.gen(function* () {
  const config = yield* readConfig;
  const src = yield* fromRoot("src");
  const disableComments = yield* countDisableComments(src);
  const css = yield* readFiles(src, /\.css$/u);
  const rules = record(config["rules"]);
  const contracts = list(ruleOptions(rules, "shadcn/no-restyle")["contracts"]);
  const allows = contracts.flatMap((contract) =>
    strings(record(contract)["allow"]).filter((entry) => entry !== "layout"),
  );
  const overrideFiles = list(config["overrides"])
    .map((override) => record(override))
    .filter((override) =>
      EffectRecord.toEntries(record(override["rules"])).some(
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
    disableComments,
    ...measureApply(css.join("\n")),
  };
});

effectTest(
  "shadcn lint exceptions do not grow",
  () =>
    Effect.gen(function* () {
      const actual = yield* measure;
      const problems = EffectRecord.toEntries(baseline).flatMap(
        ([key, limit]) => {
          const value = EffectRecord.toEntries(actual).find(
            ([name]) => name === key,
          )?.[1];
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
        },
      );
      assert.deepEqual(problems, []);
    }),
  { layer: NodeServices.layer },
);

effectTest(
  "no-restyle denies arbitrary variants and important everywhere",
  () =>
    Effect.gen(function* () {
      const config = yield* readConfig;
      const rules = record(config["rules"]);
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
    }),
  { layer: NodeServices.layer },
);

test("@apply counts arbitrary values and raw palette colors", () => {
  assert.deepEqual(
    measureApply(`
      .ok { @apply bg-background text-foreground outline-ring/50; }
      .bad { @apply p-[3px] text-gray-500 hover:bg-red-500/40 bg-[#fff] text-white!; }
    `),
    { applyArbitraryValues: 2, applyRawColors: 4 },
  );
});
