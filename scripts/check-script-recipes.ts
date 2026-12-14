import { readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { Console, Effect, Schema } from "effect";
import { NodeCatalog, validateRecipe } from "./lib/script-recipes";
import { runMain } from "./lib/run-main";
import { decodeJson, scriptError, trySync } from "./lib/script-error";

const decodeCatalog = Schema.decodeUnknownEffect(
  Schema.fromJsonString(NodeCatalog),
);

const checkScriptRecipes = Effect.fn("checkScriptRecipes")(function* () {
  const catalog = yield* trySync(() =>
    readFileSync(resolve("public/docs/node-catalog.json"), "utf8"),
  ).pipe(Effect.flatMap(decodeCatalog));
  const directory = resolve("public/docs/scripts");
  const files = (yield* trySync(() => readdirSync(directory))).filter((file) =>
    file.endsWith(".soulfire-script.json"),
  );
  if (files.length === 0)
    return yield* scriptError("No downloadable script recipes found");
  for (const file of files) {
    const recipe = yield* trySync(() =>
      readFileSync(join(directory, file), "utf8"),
    ).pipe(Effect.flatMap(decodeJson));
    yield* validateRecipe(recipe, catalog.nodes);
  }
  return yield* Console.log(
    `Validated ${files.length} paused, importable graphs against the node catalog.`,
  );
});

runMain(checkScriptRecipes());
