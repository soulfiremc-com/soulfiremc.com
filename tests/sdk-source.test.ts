import assert from "node:assert/strict";
import { NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Path } from "effect";
import { TestConsole } from "effect/testing";
import { commandOutput, runCommand } from "../scripts/lib/command";
import { cachedCheckout, checkoutProblem } from "../scripts/sdk-source";
import { effectTest } from "./effect-test";

const git = (directory: string, ...args: string[]) =>
  commandOutput("git", ["-C", directory, ...args]);

const upstream = Effect.fn("upstream")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(root, "upstream");
  yield* runCommand("git", ["init", "--quiet", directory]);
  yield* fs.writeFileString(path.join(directory, "README.md"), "pinned\n");
  yield* git(directory, "add", "README.md");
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
      assert.equal(
        yield* checkoutProblem(cache, revision),
        "it is not a Git checkout",
      );
      assert.equal(yield* cachedCheckout(cache, url, revision), cache);
      assert.equal(yield* checkoutProblem(cache, revision), undefined);
      assert.equal(yield* fs.exists(path.join(cache, "build")), false);
      assert.deepEqual(yield* TestConsole.errorLines, [
        `Replacing the cached SoulFire source in ${cache}: it is not a Git checkout.`,
      ]);

      // A checkout missing tracked files.
      yield* fs.remove(path.join(cache, "README.md"));
      assert.equal(
        yield* checkoutProblem(cache, revision),
        "its tracked files differ from the commit",
      );
      yield* cachedCheckout(cache, url, revision);
      assert.equal(yield* checkoutProblem(cache, revision), undefined);

      // A checkout with broken Git metadata.
      yield* fs.remove(path.join(cache, ".git", "HEAD"));
      assert.equal(
        yield* checkoutProblem(cache, revision),
        "Git cannot read its HEAD commit",
      );
      yield* cachedCheckout(cache, url, revision);
      assert.equal(yield* checkoutProblem(cache, revision), undefined);

      // A valid checkout is reused with its build output.
      yield* fs.writeFileString(path.join(cache, "build-output.txt"), "kept\n");
      yield* cachedCheckout(cache, url, revision);
      assert.equal(
        yield* fs.exists(path.join(cache, "build-output.txt")),
        true,
      );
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
      assert.equal(
        yield* checkoutProblem(path.join(root, "upstream"), other),
        `it is at ${revision}, not ${other}`,
      );
    }),
  { layer: NodeServices.layer },
);
