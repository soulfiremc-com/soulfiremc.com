import { Effect, FileSystem, Path } from "effect";
import { scriptError } from "./script-error";

/** Whether the generator runs with `--check` and only compares its output. */
export const checkOnly = process.argv.includes("--check");

/**
 * Writes generated documentation. With `--check`, fails when the committed
 * file differs instead of writing it.
 */
export const docsOutput = Effect.fn("docsOutput")(function* (
  file: string,
  content: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (checkOnly) {
    const current = yield* fs
      .readFileString(file)
      .pipe(Effect.orElseSucceed(() => undefined));
    return current === content
      ? undefined
      : yield* scriptError(
          `Generated documentation is stale: ${file}. Run its generator and commit the result.`,
        );
  }
  yield* fs.makeDirectory(path.dirname(file), { recursive: true });
  return yield* fs.writeFileString(file, content);
});
