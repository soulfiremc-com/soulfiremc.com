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

/** Validate the structural contract of small, acyclic documentation recipes. */
export const validateRecipe = Effect.fn("validateRecipe")(function* (
  value: unknown,
  catalog: readonly CatalogNode[],
) {
  const recipe = yield* Schema.decodeUnknownEffect(recipeSchema)(value).pipe(
    Effect.mapError((error) => RecipeError.make({ message: error.message })),
  );
  const nodes = new Map(recipe.nodes.map((node) => [node.id, node]));
  if (nodes.size !== recipe.nodes.length)
    return yield* RecipeError.make({ message: "Duplicate node ID" });
  if (new Set(recipe.edges.map((edge) => edge.id)).size !== recipe.edges.length)
    return yield* RecipeError.make({ message: "Duplicate edge ID" });
  const types = new Map(catalog.map((node) => [node.type, node]));
  const metadata = new Map<string, CatalogNode>();
  for (const node of recipe.nodes) {
    const definition = types.get(node.type);
    if (!definition)
      return yield* RecipeError.make({
        message: `Unknown node type: ${node.type}`,
      });
    metadata.set(node.id, definition);
  }
  if (![...metadata.values()].some((node) => node.trigger))
    return yield* RecipeError.make({ message: "Recipe needs a trigger" });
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
      return yield* RecipeError.make({
        message: `Unknown node or port on edge ${edge.id}`,
      });
    const key = `${edge.target}:${input.id}`;
    if (connections.has(key) && !input.multiInput)
      return yield* RecipeError.make({
        message: `Multiple sources for ${key}`,
      });
    connections.add(key);
    if (
      (input.type === "exec") !== (output.type === "exec") ||
      (input.type !== output.type &&
        input.type !== "any" &&
        output.type !== "any")
    )
      return yield* RecipeError.make({
        message: `Incompatible edge ${edge.id}: ${output.type} -> ${input.type}`,
      });
    adjacency.set(edge.source, [
      ...(adjacency.get(edge.source) ?? []),
      edge.target,
    ]);
  }
  for (const node of recipe.nodes) {
    const definition = metadata.get(node.id);
    if (!definition)
      return yield* RecipeError.make({ message: `Unknown node: ${node.id}` });
    for (const [key, dataValue] of EffectRecord.toEntries(node.data)) {
      const input = definition.inputs.find((port) => port.id === key);
      if (!input || input.type === "exec")
        return yield* RecipeError.make({
          message: `Unknown inline input ${node.id}:${key}`,
        });
      if (
        (["string", "boolean", "number"].includes(input.type) &&
          typeof dataValue !== input.type) ||
        (typeof dataValue === "number" && !Number.isFinite(dataValue))
      )
        return yield* RecipeError.make({
          message: `Invalid inline type ${node.id}:${key}`,
        });
    }
    for (const input of definition.inputs) {
      const connected = connections.has(`${node.id}:${input.id}`);
      const configured =
        EffectRecord.has(node.data, input.id) ||
        input.defaultValue !== undefined;
      if (input.required && !connected && !configured)
        return yield* RecipeError.make({
          message: `Missing required input ${node.id}:${input.id}`,
        });
      if (input.type === "exec" && !definition.trigger && !connected)
        return yield* RecipeError.make({
          message: `Unreachable action ${node.id}`,
        });
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function hasCycle(id: string): boolean {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    for (const next of adjacency.get(id) ?? []) if (hasCycle(next)) return true;
    visiting.delete(id);
    visited.add(id);
    return false;
  }
  for (const node of recipe.nodes) {
    if (hasCycle(node.id))
      return yield* RecipeError.make({
        message: "Documentation recipe contains a cycle",
      });
  }
  return recipe;
});
