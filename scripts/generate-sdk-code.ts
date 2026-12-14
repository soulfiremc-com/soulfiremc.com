import { Effect, Record as EffectRecord } from "effect";
import { readFile, writeFile } from "node:fs/promises";
import { createHighlighter } from "shiki";
import { codeColorReplacements, codeThemes } from "../src/lib/code-theme";
import { sdkCodeExamples } from "../src/lib/sdk-code-examples";
import { runMain } from "./lib/run-main";
import { encodePrettyJson, scriptError, tryPromise } from "./lib/script-error";

const outputUrl = new URL(
  "../src/components/sdk-code-html.generated.json",
  import.meta.url,
);

const generateSdkCode = Effect.fn("generateSdkCode")(function* () {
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
  const output = `${yield* encodePrettyJson(html)}\n`;

  if (!process.argv.includes("--check"))
    return yield* tryPromise(() => writeFile(outputUrl, output));
  const current = yield* tryPromise(() => readFile(outputUrl, "utf8")).pipe(
    Effect.orElseSucceed(() => ""),
  );
  return yield* current === output
    ? Effect.void
    : scriptError(
        "SDK code highlights are out of date. Run bun generate-sdk-code.",
      );
});

runMain(generateSdkCode());
