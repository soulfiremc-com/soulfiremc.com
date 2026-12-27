import assert from "node:assert/strict";
import { NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Path } from "effect";
import { TestConsole } from "effect/testing";
import { commandOutput, runCommand } from "../scripts/lib/command";
import {
  cachedCheckout,
  checkoutProblem,
  verifySdkCheckout,
} from "../scripts/sdk-source";
import { effectTest } from "./effect-test";

const git = (directory: string, ...args: string[]) =>
  commandOutput("git", ["-C", directory, ...args]);

const upstream = Effect.fn("upstream")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(root, "upstream");
  yield* runCommand("git", ["init", "--quiet", directory]);
  yield* fs.writeFileString(path.join(directory, "README.md"), "pinned\n");
  yield* fs.makeDirectory(path.join(directory, "sdk/typescript"), {
    recursive: true,
  });
  yield* fs.writeFileString(
    path.join(directory, "sdk/typescript/package.json"),
    '{"name":"@soulfiremc/sdk","version":"2.11.0"}',
  );
  yield* fs.writeFileString(
    path.join(directory, "gradle.properties"),
    "maven_version=2.11.0\nminecraft_version=26.3\n",
  );
  yield* git(
    directory,
    "add",
    "README.md",
    "sdk/typescript/package.json",
    "gradle.properties",
  );
  yield* git(
    directory,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "--quiet",
    "-m",
    "Pinned revision",
  );
  return {
    url: `file://${directory}`,
    revision: yield* git(directory, "rev-parse", "HEAD"),
  };
});

/** Checks the problem that `checkoutProblem` reports for a cache. */
const assertProblem = Effect.fn("assertProblem")(function* (
  cache: string,
  revision: string,
  expected: string | undefined,
) {
  const problem = yield* checkoutProblem(cache, revision);
  assert.equal(problem, expected);
});

/** Checks whether a path exists. */
const assertExists = Effect.fn("assertExists")(function* (
  path: string,
  expected: boolean,
) {
  const fs = yield* FileSystem.FileSystem;
  const exists = yield* fs.exists(path);
  assert.equal(exists, expected);
});

effectTest(
  "cachedCheckout replaces an invalid cache with a clean checkout",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "sdk-source-" });
      const { url, revision } = yield* upstream(root);
      const cache = path.join(root, "cache");

      // A directory left without Git metadata.
      yield* fs.makeDirectory(path.join(cache, "build"), { recursive: true });
      yield* assertProblem(cache, revision, "it is not a Git checkout");
      const checkout = yield* cachedCheckout(cache, url, revision);
      assert.equal(checkout, cache);
      yield* assertProblem(cache, revision, undefined);
      yield* assertExists(path.join(cache, "build"), false);
      const errorLines = yield* TestConsole.errorLines;
      assert.deepEqual(errorLines, [
        `Replacing the cached SoulFire source in ${cache}: it is not a Git checkout.`,
      ]);

      // A checkout missing tracked files.
      yield* fs.remove(path.join(cache, "README.md"));
      yield* assertProblem(
        cache,
        revision,
        "its tracked files differ from the commit",
      );
      yield* cachedCheckout(cache, url, revision);
      yield* assertProblem(cache, revision, undefined);

      // A checkout with broken Git metadata.
      yield* fs.remove(path.join(cache, ".git", "HEAD"));
      yield* assertProblem(cache, revision, "Git cannot read its HEAD commit");
      yield* cachedCheckout(cache, url, revision);
      yield* assertProblem(cache, revision, undefined);

      // A valid checkout is reused with its build output.
      yield* fs.writeFileString(path.join(cache, "build-output.txt"), "kept\n");
      yield* cachedCheckout(cache, url, revision);
      yield* assertExists(path.join(cache, "build-output.txt"), true);
    }),
  { layer: NodeServices.layer, testServices: true },
);

effectTest(
  "checkoutProblem reports a checkout at another revision",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "sdk-source-" });
      const { revision } = yield* upstream(root);
      const other = "0".repeat(40);
      yield* assertProblem(
        path.join(root, "upstream"),
        other,
        `it is at ${revision}, not ${other}`,
      );
    }),
  { layer: NodeServices.layer },
);

effectTest(
  "validates the release pin offline against the committed SDK and Minecraft versions",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "sdk-pin-" });
      const { revision } = yield* upstream(root);
      const directory = path.join(root, "upstream");
      const release = { version: "2.11.0", revision, minecraftVersion: "26.3" };
      yield* verifySdkCheckout(directory, release);
      for (const override of [
        { version: "2.11.1" },
        { minecraftVersion: "26.4" },
        { revision: "0".repeat(40) },
      ]) {
        const failure = yield* Effect.flip(
          verifySdkCheckout(directory, { ...release, ...override }),
        );
        assert.match(failure.message, /does not match/u);
      }
    }),
  { layer: NodeServices.layer },
);
