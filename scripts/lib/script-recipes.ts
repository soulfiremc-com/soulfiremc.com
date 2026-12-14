import { Effect, Schema, Record as EffectRecord } from "effect";

const NodePort = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: Schema.String,
  description: Schema.String,
  required: Schema.Boolean,
  defaultValue: Schema.optionalKey(Schema.Unknown),
  multiInput: Schema.optionalKey(Schema.Boolean),
});
const CatalogNodeSchema = Schema.Struct({
  type: Schema.String,
  trigger: Schema.Boolean,
  inputs: Schema.Array(NodePort),
  outputs: Schema.Array(NodePort),
});
export type CatalogNode = typeof CatalogNodeSchema.Type;

/** The parts of `public/docs/node-catalog.json` that recipes are checked against. */
export const NodeCatalog = Schema.Struct({
  nodes: Schema.Array(CatalogNodeSchema),
});

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class RecipeError extends Schema.TaggedError<
  RecipeError,
  { readonly brand: unique symbol }
>()("RecipeError", { message: Schema.String }) {}
export const recipeSchema = Schema.Struct({
  version: Schema.Literal(1),
  name: Schema.String.check(Schema.isMinLength(1)),
  description: Schema.String,
  paused: Schema.Literal(true),
  nodes: Schema.Struct({
    id: Schema.String.check(Schema.isMinLength(1)),
    type: Schema.String.check(Schema.isMinLength(1)),
    position: Schema.Struct({
      x: Schema.Finite.check(Schema.isFinite()),
      y: Schema.Finite.check(Schema.isFinite()),
    }),
    data: Schema.Record(Schema.String, Schema.Unknown),
  })
    .pipe(Schema.Array, Schema.mutable)
    .check(Schema.isMinLength(1)),
  edges: Schema.Struct({
    id: Schema.String.check(Schema.isMinLength(1)),
    source: Schema.String,
    target: Schema.String,
    sourceHandle: Schema.String,
    targetHandle: Schema.String,
  }).pipe(Schema.Array, Schema.mutable),
});

type Recipe = typeof recipeSchema.Type;

/** Validate the structural contract of small, acyclic documentation recipes. */
export const validateRecipe = Effect.fn("validateRecipe")(function* (
  value: unknown,
  catalog: readonly CatalogNode[],
) {
  const recipe = yield* Schema.decodeUnknownEffect(recipeSchema)(value).pipe(
    Effect.mapError((error) => RecipeError.make({ message: error.message })),
  );
  yield* Effect.try({
    try: () => {
      checkGraph(recipe, catalog);
    },
    catch: (cause) =>
      RecipeError.make({
        message: cause instanceof Error ? cause.message : String(cause),
      }),
  });
  return recipe;
});

/** Throws on the first broken graph rule. validateRecipe turns it into a RecipeError. */
function checkGraph(recipe: Recipe, catalog: readonly CatalogNode[]) {
  const nodes = new Map(recipe.nodes.map((node) => [node.id, node]));
  if (nodes.size !== recipe.nodes.length) throw new Error("Duplicate node ID");
  if (new Set(recipe.edges.map((edge) => edge.id)).size !== recipe.edges.length)
    throw new Error("Duplicate edge ID");
  const types = new Map(catalog.map((node) => [node.type, node]));
  const metadata = new Map(
    recipe.nodes.map((node) => {
      const definition = types.get(node.type);
      if (!definition) throw new Error(`Unknown node type: ${node.type}`);
      return [node.id, definition];
    }),
  );
  if (![...metadata.values()].some((node) => node.trigger))
    throw new Error("Recipe needs a trigger");
  const connections = new Set<string>();
  const adjacency = new Map<string, string[]>();
  for (const edge of recipe.edges) {
    const output = metadata
      .get(edge.source)
      ?.outputs.find((port) => port.id === edge.sourceHandle);
    const input = metadata
      .get(edge.target)
      ?.inputs.find((port) => port.id === edge.targetHandle);
    if (!output || !input)
      throw new Error(`Unknown node or port on edge ${edge.id}`);
    const key = `${edge.target}:${input.id}`;
    if (connections.has(key) && !input.multiInput)
      throw new Error(`Multiple sources for ${key}`);
    connections.add(key);
    if (
      (input.type === "exec") !== (output.type === "exec") ||
      (input.type !== output.type &&
        input.type !== "any" &&
        output.type !== "any")
    )
      throw new Error(
        `Incompatible edge ${edge.id}: ${output.type} -> ${input.type}`,
      );
    adjacency.set(edge.source, [
      ...(adjacency.get(edge.source) ?? []),
      edge.target,
    ]);
  }
  for (const node of recipe.nodes) {
    const definition = metadata.get(node.id);
    if (!definition) throw new Error(`Unknown node: ${node.id}`);
    for (const [key, dataValue] of EffectRecord.toEntries(node.data)) {
      const input = definition.inputs.find((port) => port.id === key);
      if (!input || input.type === "exec")
        throw new Error(`Unknown inline input ${node.id}:${key}`);
      if (
        (["string", "boolean", "number"].includes(input.type) &&
          typeof dataValue !== input.type) ||
        (typeof dataValue === "number" && !Number.isFinite(dataValue))
      )
        throw new Error(`Invalid inline type ${node.id}:${key}`);
    }
    for (const input of definition.inputs) {
      const connected = connections.has(`${node.id}:${input.id}`);
      const configured =
        EffectRecord.has(node.data, input.id) ||
        input.defaultValue !== undefined;
      if (input.required && !connected && !configured)
        throw new Error(`Missing required input ${node.id}:${input.id}`);
      if (input.type === "exec" && !definition.trigger && !connected)
        throw new Error(`Unreachable action ${node.id}`);
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(id: string) {
    if (visiting.has(id))
      throw new Error("Documentation recipe contains a cycle");
    if (visited.has(id)) return;
    visiting.add(id);
    for (const next of adjacency.get(id) ?? []) visit(next);
    visiting.delete(id);
    visited.add(id);
  }
  for (const node of recipe.nodes) {
    visit(node.id);
  }
}
