import { expect } from "bun:test";
import { Effect, FileSystem } from "effect";
import { HttpClient } from "effect/http";
import { scriptLayer } from "../scripts/lib/run-main";
import { effectTest } from "./effect-test";

effectTest(
  "scriptLayer gives scripts an HTTP client and the Node file system",
  () =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const fs = yield* FileSystem.FileSystem;
      expect(typeof client.execute).toBe("function");
      const packageExists = yield* fs.exists("package.json");
      expect(packageExists).toBe(true);
    }),
  { layer: scriptLayer },
);
