import { Effect, FileSystem, Path } from "effect";

/** Lists the files below a directory, recursively, as absolute paths. */
export const listFiles = Effect.fn("listFiles")(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fs.readDirectory(directory, { recursive: true });
  const files = yield* Effect.forEach(
    entries.map((entry) => path.join(directory, entry)),
    (file) =>
      fs
        .stat(file)
        .pipe(Effect.map((info) => (info.type === "File" ? [file] : []))),
    { concurrency: 16 },
  );
  return files.flat();
});
