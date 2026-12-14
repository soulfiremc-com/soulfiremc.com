import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Config, Effect, Schema } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { printError, printLine } from "./lib/output";
import { runMain } from "./lib/run-main";

/**
 * Point the SDK docs at the latest published SoulFire release.
 *
 * Builds run this before generating docs output, so examples, install
 * commands, and the node reference follow new releases without manual pins.
 * Set SOULFIRE_SDK_VERSION to choose a release. Without network access the
 * committed release stays in use.
 */
const releaseFile = resolve("src/lib/sdk-release.json");
const repository = "https://github.com/soulfiremc-com/SoulFire";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class SyncSdkVersionError extends Schema.TaggedError<
  SyncSdkVersionError,
  { readonly brand: unique symbol }
>()("SyncSdkVersionError", { message: Schema.String }) {}

const SdkRelease = Schema.Struct({
  version: Schema.String,
  revision: Schema.String,
  minecraftVersion: Schema.String,
});
const SdkReleaseJson = Schema.fromJsonString(SdkRelease);
const SdkReleaseFile = Schema.fromJsonString(SdkRelease, { space: 2 });

const decodeDistTags = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({ latest: Schema.optionalKey(Schema.Unknown) }),
  ),
);

const fail = (message: string) => SyncSdkVersionError.make({ message });

/** Keeps the message of a thrown error, which the fallback warning prints. */
const toSyncError = (cause: unknown) =>
  fail(cause instanceof Error ? cause.message : String(cause));

const optionalEnv = (name: string) =>
  Config.String(name).pipe(Config.withDefault(""));

const readCurrentRelease = Effect.try({
  try: () => readFileSync(releaseFile, "utf8"),
  catch: toSyncError,
}).pipe(Effect.flatMap(Schema.decodeUnknownEffect(SdkReleaseJson)));

/** Reads a text response with the same 15 second limit for each request. */
const getText = Effect.fn("getText")(function* (url: string) {
  const response = yield* HttpClient.get(url);
  const text = yield* response.text;
  return {
    ok: response.status >= 200 && response.status < 300,
    status: response.status,
    text,
  };
}, Effect.timeout("15 seconds"));

const latestSdkVersion = Effect.fn("latestSdkVersion")(function* () {
  const response = yield* getText(
    "https://registry.npmjs.org/-/package/@soulfiremc/sdk/dist-tags",
  );
  if (!response.ok)
    return yield* fail(`npm registry returned ${response.status}`);
  const tags = yield* decodeDistTags(response.text);
  if (typeof tags.latest !== "string" || !/^\d+\.\d+\.\d+$/u.test(tags.latest))
    return yield* fail("npm registry returned no stable latest version");
  return tags.latest;
});

const tagRevision = Effect.fn("tagRevision")(function* (version: string) {
  const output = yield* Effect.try({
    try: () =>
      execFileSync(
        "git",
        ["ls-remote", "--tags", repository, `refs/tags/${version}`],
        { encoding: "utf8", timeout: 30_000 },
      ).trim(),
    catch: toSyncError,
  });
  const revision = output.split(/\s+/u)[0];
  if (!revision || !/^[0-9a-f]{40}$/u.test(revision))
    return yield* fail(`SoulFire has no ${version} tag`);
  return revision;
});

const minecraftVersion = Effect.fn("minecraftVersion")(function* (
  revision: string,
) {
  const response = yield* getText(
    `https://raw.githubusercontent.com/soulfiremc-com/SoulFire/${revision}/gradle.properties`,
  );
  if (!response.ok)
    return yield* fail(`gradle.properties returned ${response.status}`);
  const [, version] = /^minecraft_version=(\S+)$/mu.exec(response.text) ?? [];
  if (!version)
    return yield* fail("gradle.properties has no minecraft_version");
  return version;
});

const resolveRelease = Effect.fn("resolveRelease")(function* (
  requestedVersion: string,
) {
  const version = requestedVersion.trim() || (yield* latestSdkVersion());
  const revision = yield* tagRevision(version);
  return {
    version,
    revision,
    minecraftVersion: yield* minecraftVersion(revision),
  };
});

const syncSdkVersion = Effect.fn("syncSdkVersion")(function* () {
  const current = yield* readCurrentRelease;
  const requestedVersion = yield* optionalEnv("SOULFIRE_SDK_VERSION");
  const ci = yield* optionalEnv("CI");

  yield* Effect.gen(function* () {
    const release = yield* resolveRelease(requestedVersion);
    const releaseJson = yield* Schema.encodeEffect(SdkReleaseJson)(release);
    const currentJson = yield* Schema.encodeEffect(SdkReleaseJson)(current);
    if (releaseJson === currentJson) {
      yield* Effect.sync(() => {
        printLine(`SoulFire SDK ${release.version} is current.`);
      });
      return;
    }
    const contents = yield* Schema.encodeEffect(SdkReleaseFile)(release);
    yield* Effect.try({
      try: () => {
        writeFileSync(releaseFile, `${contents}\n`);
      },
      catch: toSyncError,
    });
    yield* Effect.sync(() => {
      printLine(
        `SoulFire SDK ${current.version} -> ${release.version} (${release.revision}).`,
      );
    });
  }).pipe(
    Effect.catch((error) =>
      ci || requestedVersion
        ? Effect.fail(error)
        : Effect.sync(() => {
            printError(
              `Could not check the latest SoulFire SDK, keeping ${current.version}:`,
              error.message,
            );
          }),
    ),
  );
});

// oxlint-disable-next-line effecttsgo/strict-effect-provide -- The script entry point provides its HTTP client once.
runMain(syncSdkVersion().pipe(Effect.provide(FetchHttpClient.layer)));
