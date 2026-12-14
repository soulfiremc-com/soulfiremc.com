import { Effect, FileSystem, Path, Record as EffectRecord } from "effect";
import { createHighlighter } from "shiki";
import { codeColorReplacements, codeThemes } from "../src/lib/code-theme";
import { sdkCodeExamples } from "../src/lib/sdk-code-examples";
import { runMain } from "./lib/run-main";
import { encodePrettyJson, scriptError, tryPromise } from "./lib/script-error";

const generateSdkCode = Effect.fn("generateSdkCode")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const output = yield* path.fromFileUrl(
    new URL("../src/components/sdk-code-html.generated.json", import.meta.url),
  );
  const highlighter = yield* tryPromise(() =>
    createHighlighter({
      themes: EffectRecord.values(codeThemes),
      langs: ["typescript", "python"],
    }),
  );

  const html = EffectRecord.fromEntries(
    EffectRecord.toEntries(sdkCodeExamples).map(([language, code]) => [
      language,
      highlighter.codeToHtml(code, {
        lang: language,
        themes: codeThemes,
        colorReplacements: codeColorReplacements,
        defaultColor: false,
      }),
    ]),
  );
  const generated = `${yield* encodePrettyJson(html)}\n`;

  if (!process.argv.includes("--check"))
    return yield* fs.writeFileString(output, generated);
  const current = yield* fs
    .readFileString(output)
    .pipe(Effect.orElseSucceed(() => ""));
  return yield* current === generated
    ? Effect.void
    : scriptError(
        "SDK code highlights are out of date. Run bun generate-sdk-code.",
      );
});

runMain(generateSdkCode());
