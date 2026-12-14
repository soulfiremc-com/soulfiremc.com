#!/usr/bin/env tsx
import { Effect } from "effect";
import { runCommand } from "./lib/command";
import { runMain } from "./lib/run-main";

const generateAuthSchema = Effect.fn("generateAuthSchema")(function* () {
  yield* runCommand("bunx", [
    "auth@1.7.3",
    "generate",
    "--config",
    "./src/lib/auth.ts",
    "--output",
    "./src/lib/db/auth-schema.ts",
    "--yes",
  ]);
  yield* runCommand("bunx", [
    "oxfmt",
    "--write",
    "./src/lib/db/auth-schema.ts",
  ]);
});

runMain(generateAuthSchema());
