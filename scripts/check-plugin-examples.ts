import { Console, Effect, FileSystem, Path } from "effect";
import { sdkSource } from "./sdk-source";
import { runCommand } from "./lib/command";
import { docTestBlocks } from "./lib/doc-tests";
import { runMain } from "./lib/run-main";
import { encodeJson, scriptError, trySync } from "./lib/script-error";

const checkPluginExamples = Effect.fn("checkPluginExamples")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const checkout = yield* sdkSource();
  const directory = yield* fs.makeTempDirectoryScoped({
    prefix: "soulfire-plugin-docs-",
  });
  const classpath = path.join(directory, "classpath.txt");
  const init = path.join(directory, "docs.gradle");
  const classpathLiteral = yield* encodeJson(classpath);
  yield* fs.writeFileString(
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
  yield* runCommand(
    path.join(checkout, "gradlew"),
    [
      ":mod:compileJava",
      ":mod:docsCompileClasspath",
      "--init-script",
      init,
      "--no-configuration-cache",
      "--console=plain",
    ],
    { cwd: checkout },
  );
  const files: string[] = [];
  for (const page of ["first-plugin", "bot-control-and-direct-access"]) {
    const file = `content/docs/(main)/development/${page}.mdx`;
    const source = yield* fs.readFileString(file);
    const blocks = yield* trySync(() => docTestBlocks(source));
    for (const block of blocks) {
      const filename = /title="([\w]+\.java)"/u.exec(block.meta)?.[1];
      if (block.lang !== "java" || !filename)
        return yield* scriptError(`Invalid native doc-test in ${file}`);
      let code = block.value;
      if (block.meta.includes('context="bot"')) {
        const imports = [...code.matchAll(/^import .*;$/gmu)].map(
          (match) => match[0],
        );
        const body = code.replaceAll(/^import .*;\n?/gmu, "");
        code = `${imports.join("\n")}\nclass ${filename.slice(0, -5)} {\n  static void run(com.soulfiremc.server.bot.BotConnection connection) {\n${body}\n  }\n}\n`;
      }
      const target = path.join(directory, filename);
      yield* fs.writeFileString(target, code);
      files.push(target);
    }
  }
  if (files.length < 4)
    return yield* scriptError("Missing native documentation examples");
  const compileClasspath = yield* fs.readFileString(classpath);
  yield* runCommand("javac", [
    "--release",
    "25",
    "-proc:none",
    "-classpath",
    compileClasspath,
    "-d",
    path.join(directory, "classes"),
    ...files,
  ]);
  return yield* Console.log(
    `Compiled ${files.length} Java documentation examples against the pinned backend.`,
  );
}, Effect.scoped);

runMain(checkPluginExamples());
