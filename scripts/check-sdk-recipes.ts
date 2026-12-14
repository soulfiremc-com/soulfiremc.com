import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, basename } from "node:path";
import { tmpdir } from "node:os";
import { Config, Console, Effect, Option } from "effect";
import { buildSdk, sdkSource, sdkRevision } from "./sdk-source";
import { sdkCodeExamples } from "../src/lib/sdk-code-examples";
import { replaceSdkReleaseTokens } from "../src/lib/sdk-release";
import { docTestBlocks } from "./lib/doc-tests";
import { runMain } from "./lib/run-main";
import { encodeJson, scriptError, trySync } from "./lib/script-error";

const run = (command: string, args: readonly string[], cwd?: string) =>
  trySync(() =>
    execFileSync(command, args, {
      ...(cwd === undefined ? {} : { cwd }),
      stdio: "inherit",
    }),
  );

const write = (path: string, content: string) =>
  trySync(() => {
    writeFileSync(path, content);
  });

/** Creates a recipe directory in the SDK checkout and removes it afterwards. */
const recipeDirectory = (source: string) =>
  Effect.acquireRelease(
    trySync(() => mkdtempSync(join(source, "sdk/typescript/.docs-recipes-"))),
    (directory) =>
      Effect.sync(() => {
        rmSync(directory, { recursive: true, force: true });
      }),
  );

const checkSdkRecipes = Effect.fn("checkSdkRecipes")(function* () {
  const source = yield* sdkSource();
  yield* trySync(() => {
    buildSdk(source);
  });
  yield* run("bun", ["run", "build"], join(source, "sdk/beat-game"));
  const directory = yield* recipeDirectory(source);
  const typescriptFiles: string[] = [];
  const pythonFiles: string[] = [];
  const documents = (yield* trySync(() =>
    readdirSync(resolve("content/docs/(main)/(automation)/sdk"), {
      recursive: true,
    }),
  )).filter(
    (file): file is string => typeof file === "string" && file.endsWith(".mdx"),
  );

  const homepageTypescript = join(directory, "homepage.ts");
  const homepagePython = join(directory, "homepage.py");
  yield* write(homepageTypescript, sdkCodeExamples.typescript);
  yield* write(homepagePython, sdkCodeExamples.python);
  typescriptFiles.push(homepageTypescript);
  pythonFiles.push(homepagePython);
  for (const document of documents) {
    const path = resolve("content/docs/(main)/(automation)/sdk", document);
    const blocks = yield* trySync(() =>
      docTestBlocks(readFileSync(path, "utf8")),
    );
    if (
      document.startsWith("recipes/") &&
      document !== "recipes/index.mdx" &&
      blocks.length !== 2
    )
      return yield* scriptError(
        `Recipe must contain two complete doc-test programs: ${path}`,
      );
    for (const block of blocks) {
      const filename = /title="([^"]+)"/u.exec(block.meta)?.[1];
      if (
        !filename ||
        !["ts", "python"].includes(block.lang ?? "") ||
        !/^[\w.-]+\.(ts|py)$/u.test(filename)
      )
        return yield* scriptError(`Invalid doc-test block: ${path}`);
      const output = join(
        directory,
        `${typescriptFiles.length + pythonFiles.length}-${filename}`,
      );
      yield* write(output, replaceSdkReleaseTokens(block.value));
      if (block.lang === "ts") typescriptFiles.push(output);
      else pythonFiles.push(output);
    }
  }
  if (typescriptFiles.length === 0 || pythonFiles.length === 0)
    return yield* scriptError("No SDK examples found");
  yield* run("bunx", [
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
  const environment = join(tmpdir(), `soulfire-docs-python-${sdkRevision}`);
  const configuredPython = yield* Config.option(
    Config.String("SOULFIRE_DOCS_PYTHON"),
  );
  const python = Option.getOrElse(configuredPython, () =>
    join(environment, "bin/python"),
  );
  if (Option.isNone(configuredPython) && !existsSync(python))
    yield* run("python3.14", ["-m", "venv", environment]);
  yield* run(python, [
    "-m",
    "pip",
    "install",
    "--quiet",
    "-e",
    join(source, "sdk/python"),
    "pyright==1.1.411",
  ]);
  const config = join(directory, "pyrightconfig.json");
  const pyrightConfig = yield* encodeJson({
    include: pythonFiles.map((file) => basename(file)),
    pythonVersion: "3.14",
    typeCheckingMode: "strict",
  });
  yield* write(config, pyrightConfig);
  yield* run(python, [
    "-m",
    "pyright",
    "--pythonpath",
    python,
    "--project",
    config,
  ]);
  yield* run(python, ["-m", "py_compile", ...pythonFiles]);
  return yield* Console.log(
    `Typechecked ${typescriptFiles.length} TypeScript and ${pythonFiles.length} Python programs from ${documents.length} SDK pages and the homepage.`,
  );
}, Effect.scoped);

runMain(checkSdkRecipes());
