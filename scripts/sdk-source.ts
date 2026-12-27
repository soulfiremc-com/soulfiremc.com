import { tmpdir } from "node:os";
import {
  Config,
  Console,
  Effect,
  FileSystem,
  Option,
  Path,
  Schema,
} from "effect";
import { sdkRelease, type SdkRelease } from "../src/lib/sdk-release";
import { commandOutput, runCommand } from "./lib/command";
import { scriptError } from "./lib/script-error";

export const sdkRepository = "https://github.com/soulfiremc-com/SoulFire";
export const sdkRevision = sdkRelease.revision;

const git = (directory: string, ...args: string[]) =>
  commandOutput("git", ["-C", directory, ...args]);

/**
 * Returns why a directory is not a clean checkout of the revision, or
 * undefined when it is one. Untracked files such as build output are allowed.
 */
export const checkoutProblem = Effect.fn("checkoutProblem")(function* (
  directory: string,
  revision: string,
  { requireClean = true } = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (!(yield* fs.exists(path.join(directory, ".git"))))
    return "it is not a Git checkout";
  const head = yield* git(
    directory,
    "rev-parse",
    "--verify",
    "HEAD^{commit}",
  ).pipe(Effect.option);
  if (Option.isNone(head)) return "Git cannot read its HEAD commit";
  if (head.value !== revision) return `it is at ${head.value}, not ${revision}`;
  if (!requireClean) return undefined;
  const status = yield* git(
    directory,
    "status",
    "--porcelain",
    "--untracked-files=no",
  ).pipe(Effect.option);
  if (Option.isNone(status)) return "Git cannot read its working tree";
  if (status.value) return "its tracked files differ from the commit";
  return undefined;
});

const clone = Effect.fn("clone")(function* (
  repository: string,
  revision: string,
  directory: string,
) {
  yield* runCommand("git", ["init", "--quiet", directory]);
  for (const args of [
    ["remote", "add", "origin", repository],
    ["fetch", "--quiet", "--depth", "1", "origin", revision],
    ["checkout", "--quiet", "--detach", "FETCH_HEAD"],
  ])
    yield* runCommand("git", ["-C", directory, ...args]);
});

/**
 * Returns a clean checkout of the revision in the cache directory. An invalid
 * cached checkout, such as one left by an interrupted clone, is replaced. The
 * clone happens in a sibling directory and moves into place when complete.
 */
export const cachedCheckout = Effect.fn("cachedCheckout")(function* (
  directory: string,
  repository: string,
  revision: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const problem = yield* checkoutProblem(directory, revision);
  if (problem === undefined) return directory;
  if (yield* fs.exists(directory)) {
    yield* Console.error(
      `Replacing the cached SoulFire source in ${directory}: ${problem}.`,
    );
    yield* fs.remove(directory, { recursive: true, force: true });
  }
  yield* fs.makeDirectory(path.dirname(directory), { recursive: true });
  const staging = `${directory}.partial-${process.pid}`;
  const removeStaging = fs.remove(staging, { recursive: true, force: true });
  yield* removeStaging;
  yield* Effect.gen(function* () {
    yield* clone(repository, revision, staging);
    const cloned = yield* checkoutProblem(staging, revision);
    return cloned === undefined
      ? yield* fs.rename(staging, directory)
      : yield* scriptError(`Cloned SoulFire source is invalid: ${cloned}`);
  }).pipe(
    Effect.ensuring(
      removeStaging.pipe(
        Effect.catch(() => Effect.logDebug("SDK staging cleanup failed")),
      ),
    ),
  );
  return directory;
});

const decodeSdkPackage = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      name: Schema.Literal("@soulfiremc/sdk"),
      version: Schema.String,
    }),
  ),
);

/** Verify the committed release metadata against the same source the examples use. */
export const verifySdkCheckout = Effect.fn("verifySdkCheckout")(function* (
  directory: string,
  release: SdkRelease,
) {
  const head = yield* git(directory, "rev-parse", "HEAD^{commit}");
  if (head !== release.revision)
    return yield* scriptError(
      "The SDK checkout does not match the pinned commit.",
    );
  const sdk = yield* git(
    directory,
    "show",
    "HEAD:sdk/typescript/package.json",
  ).pipe(Effect.flatMap(decodeSdkPackage));
  const properties = yield* git(directory, "show", "HEAD:gradle.properties");
  const server = /^maven_version=(\S+)$/mu.exec(properties)?.[1];
  const minecraft = /^minecraft_version=(\S+)$/mu.exec(properties)?.[1];
  if (
    !/^\d+\.\d+\.\d+$/u.test(release.version) ||
    sdk.version !== release.version ||
    server !== release.version
  )
    return yield* scriptError(
      `SDK release ${release.version} does not match the TypeScript package and server versions at ${head}. Run bun run sync-sdk-version.`,
    );
  if (!release.minecraftVersion || minecraft !== release.minecraftVersion)
    return yield* scriptError(
      `Minecraft version ${release.minecraftVersion} does not match gradle.properties at ${head}. Run bun run sync-sdk-version.`,
    );
  return directory;
});

/**
 * Returns the SoulFire source at the pinned revision. SOULFIRE_SDK_SOURCE
 * selects your own checkout, which must already be at that revision. Without
 * it, the source is cached in the system temporary directory.
 */
export const sdkSource = Effect.fn("sdkSource")(function* () {
  const path = yield* Path.Path;
  const configured = yield* Config.String("SOULFIRE_SDK_SOURCE").pipe(
    Config.withDefault(""),
  );
  if (!/^[0-9a-f]{40}$/u.test(sdkRevision))
    return yield* scriptError("The SDK release must pin a full commit ID.");
  const directory =
    configured === ""
      ? yield* cachedCheckout(
          path.join(tmpdir(), "soulfire-docs-sdk", sdkRevision),
          sdkRepository,
          sdkRevision,
        )
      : path.resolve(configured);
  const problem = yield* checkoutProblem(directory, sdkRevision, {
    requireClean: false,
  });
  if (problem !== undefined)
    return yield* scriptError(
      `SOULFIRE_SDK_SOURCE (${directory}) cannot be used: ${problem}.`,
    );
  return yield* verifySdkCheckout(directory, sdkRelease);
});

export const buildSdk = Effect.fn("buildSdk")(function* (directory: string) {
  const path = yield* Path.Path;
  yield* runCommand("bun", ["install", "--frozen-lockfile"], {
    cwd: directory,
  });
  yield* runCommand("bun", ["run", "build"], {
    cwd: path.join(directory, "sdk/typescript"),
  });
});
