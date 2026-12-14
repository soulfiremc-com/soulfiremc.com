import { tmpdir } from "node:os";
import { Config, Console, Effect, FileSystem, Option, Path } from "effect";
import { buildSdk, sdkSource, sdkRevision } from "./sdk-source";
import { sdkCodeExamples } from "../src/lib/sdk-code-examples";
import { replaceSdkReleaseTokens } from "../src/lib/sdk-release";
import { runCommand } from "./lib/command";
import { docTestBlocks } from "./lib/doc-tests";
import { runMain } from "./lib/run-main";
import { encodeJson, scriptError, trySync } from "./lib/script-error";

/** Creates a recipe directory in the SDK checkout and removes it afterwards. */
const recipeDirectory = Effect.fn("recipeDirectory")(function* (
  source: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.makeTempDirectoryScoped({
    directory: path.join(source, "sdk/typescript"),
    prefix: ".docs-recipes-",
  });
});

const checkSdkRecipes = Effect.fn("checkSdkRecipes")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const source = yield* sdkSource();
  yield* buildSdk(source);
  yield* runCommand("bun", ["run", "build"], {
    cwd: path.join(source, "sdk/beat-game"),
  });
  const directory = yield* recipeDirectory(source);
  const typescriptFiles: string[] = [];
  const pythonFiles: string[] = [];
  const documents = (yield* fs.readDirectory(
    path.resolve("content/docs/(main)/(automation)/sdk"),
    { recursive: true },
  )).filter((file) => file.endsWith(".mdx"));

  const homepageTypescript = path.join(directory, "homepage.ts");
  const homepagePython = path.join(directory, "homepage.py");
  yield* fs.writeFileString(homepageTypescript, sdkCodeExamples.typescript);
  yield* fs.writeFileString(homepagePython, sdkCodeExamples.python);
  typescriptFiles.push(homepageTypescript);
  pythonFiles.push(homepagePython);
  for (const document of documents) {
    const file = path.resolve("content/docs/(main)/(automation)/sdk", document);
    const mdx = yield* fs.readFileString(file);
    const blocks = yield* trySync(() => docTestBlocks(mdx));
    if (
      document.startsWith("recipes/") &&
      document !== "recipes/index.mdx" &&
      blocks.length !== 2
    )
      return yield* scriptError(
        `Recipe must contain two complete doc-test programs: ${file}`,
      );
    for (const block of blocks) {
      const filename = /title="([^"]+)"/u.exec(block.meta)?.[1];
      if (
        !filename ||
        !["ts", "python"].includes(block.lang ?? "") ||
        !/^[\w.-]+\.(ts|py)$/u.test(filename)
      )
        return yield* scriptError(`Invalid doc-test block: ${file}`);
      const output = path.join(
        directory,
        `${typescriptFiles.length + pythonFiles.length}-${filename}`,
      );
      yield* fs.writeFileString(output, replaceSdkReleaseTokens(block.value));
      if (block.lang === "ts") typescriptFiles.push(output);
      else pythonFiles.push(output);
    }
  }
  if (typescriptFiles.length === 0 || pythonFiles.length === 0)
    return yield* scriptError("No SDK examples found");
  yield* runCommand("bunx", [
    "tsc",
    "--ignoreConfig",
    "--noEmit",
    "--target",
    "esnext",
    "--module",
    "esnext",
    "--moduleResolution",
    "bundler",
    "--skipLibCheck",
    "--strict",
    "--types",
    "node",
    ...typescriptFiles,
  ]);
  const environment = path.join(
    tmpdir(),
    `soulfire-docs-python-${sdkRevision}`,
  );
  const configuredPython = yield* Config.option(
    Config.String("SOULFIRE_DOCS_PYTHON"),
  );
  const python = Option.getOrElse(configuredPython, () =>
    path.join(environment, "bin/python"),
  );
  if (Option.isNone(configuredPython) && !(yield* fs.exists(python)))
    yield* runCommand("python3.14", ["-m", "venv", environment]);
  yield* runCommand(python, [
    "-m",
    "pip",
    "install",
    "--quiet",
    "-e",
    path.join(source, "sdk/python"),
    "pyright==1.1.411",
  ]);
  const config = path.join(directory, "pyrightconfig.json");
  const pyrightConfig = yield* encodeJson({
    include: pythonFiles.map((file) => path.basename(file)),
    pythonVersion: "3.14",
    typeCheckingMode: "strict",
  });
  yield* fs.writeFileString(config, pyrightConfig);
  yield* runCommand(python, [
    "-m",
    "pyright",
    "--pythonpath",
    python,
    "--project",
    config,
  ]);
  yield* runCommand(python, ["-m", "py_compile", ...pythonFiles]);
  return yield* Console.log(
    `Typechecked ${typescriptFiles.length} TypeScript and ${pythonFiles.length} Python programs from ${documents.length} SDK pages and the homepage.`,
  );
}, Effect.scoped);

runMain(checkSdkRecipes());
