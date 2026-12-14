import { Console, Effect, FileSystem, Path, Schema } from "effect";
import { NodeCatalog, validateRecipe } from "./lib/script-recipes";
import { runMain } from "./lib/run-main";
import { decodeJson, scriptError } from "./lib/script-error";

const decodeCatalog = Schema.decodeUnknownEffect(
  Schema.fromJsonString(NodeCatalog),
);

const checkScriptRecipes = Effect.fn("checkScriptRecipes")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const catalog = yield* fs
    .readFileString(path.resolve("public/docs/node-catalog.json"))
    .pipe(Effect.flatMap(decodeCatalog));
  const directory = path.resolve("public/docs/scripts");
  const files = (yield* fs.readDirectory(directory)).filter((file) =>
    file.endsWith(".soulfire-script.json"),
  );
  if (files.length === 0)
    return yield* scriptError("No downloadable script recipes found");
  for (const file of files) {
    const recipe = yield* fs
      .readFileString(path.join(directory, file))
      .pipe(Effect.flatMap(decodeJson));
    yield* validateRecipe(recipe, catalog.nodes);
  }
  return yield* Console.log(
    `Validated ${files.length} paused, importable graphs against the node catalog.`,
  );
});

runMain(checkScriptRecipes());
