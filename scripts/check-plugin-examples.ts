import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Console, Effect } from "effect";
import { sdkSource } from "./sdk-source";
import { docTestBlocks } from "./lib/doc-tests";
import { runMain } from "./lib/run-main";
import { encodeJson, scriptError, trySync } from "./lib/script-error";

/** Creates a temporary directory that is removed when the scope closes. */
const temporaryDirectory = Effect.acquireRelease(
  trySync(() => mkdtempSync(join(tmpdir(), "soulfire-plugin-docs-"))),
  (directory) =>
    Effect.sync(() => {
      rmSync(directory, { recursive: true, force: true });
    }),
);

const checkPluginExamples = Effect.fn("checkPluginExamples")(function* () {
  const checkout = yield* sdkSource();
  const directory = yield* temporaryDirectory;
  const classpath = join(directory, "classpath.txt");
  const init = join(directory, "docs.gradle");
  const classpathLiteral = yield* encodeJson(classpath);
  yield* trySync(() => {
    writeFileSync(
      init,
      `allprojects { project ->
  if (project.path == ':mod') {
    project.tasks.register('docsCompileClasspath') {
      doLast {
        def main = project.extensions.getByType(org.gradle.api.tasks.SourceSetContainer).getByName('main')
        new File(${classpathLiteral}).text = main.compileClasspath.asPath + File.pathSeparator + main.output.asPath
      }
    }
  }
}\n`,
    );
  });
  yield* trySync(() =>
    execFileSync(
      join(checkout, "gradlew"),
      [
        ":mod:compileJava",
        ":mod:docsCompileClasspath",
        "--init-script",
        init,
        "--no-configuration-cache",
        "--console=plain",
      ],
      { cwd: checkout, stdio: "inherit" },
    ),
  );
  const files: string[] = [];
  for (const page of ["first-plugin", "bot-control-and-direct-access"]) {
    const path = `content/docs/(main)/development/${page}.mdx`;
    const blocks = yield* trySync(() =>
      docTestBlocks(readFileSync(path, "utf8")),
    );
    for (const block of blocks) {
      const filename = /title="([\w]+\.java)"/u.exec(block.meta)?.[1];
      if (block.lang !== "java" || !filename)
        return yield* scriptError(`Invalid native doc-test in ${path}`);
      let code = block.value;
      if (block.meta.includes('context="bot"')) {
        const imports = [...code.matchAll(/^import .*;$/gmu)].map(
          (match) => match[0],
        );
        const body = code.replaceAll(/^import .*;\n?/gmu, "");
        code = `${imports.join("\n")}\nclass ${filename.slice(0, -5)} {\n  static void run(com.soulfiremc.server.bot.BotConnection connection) {\n${body}\n  }\n}\n`;
      }
      const target = join(directory, filename);
      yield* trySync(() => {
        writeFileSync(target, code);
      });
      files.push(target);
    }
  }
  if (files.length < 4)
    return yield* scriptError("Missing native documentation examples");
  const compileClasspath = yield* trySync(() =>
    readFileSync(classpath, "utf8"),
  );
  yield* trySync(() =>
    execFileSync(
      "javac",
      [
        "--release",
        "25",
        "-proc:none",
        "-classpath",
        compileClasspath,
        "-d",
        join(directory, "classes"),
        ...files,
      ],
      { stdio: "inherit" },
    ),
  );
  return yield* Console.log(
    `Compiled ${files.length} Java documentation examples against the pinned backend.`,
  );
}, Effect.scoped);

runMain(checkPluginExamples());
