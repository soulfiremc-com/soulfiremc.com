import { strict as assert } from "node:assert";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Effect, Schema } from "effect";
import {
  recipeSchema,
  validateRecipe,
  type CatalogNode,
} from "../scripts/lib/script-recipes";
import { defined } from "./support/defined";
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- public/docs/node-catalog.json is generated from the server and has this shape
const catalogFile = JSON.parse(
  readFileSync("public/docs/node-catalog.json", "utf8"),
) as { nodes: CatalogNode[] };
const catalog = catalogFile.nodes;
const decodeRecipe = Schema.decodeUnknownSync(
  Schema.fromJsonString(recipeSchema),
);
const fixture = () =>
  decodeRecipe(
    readFileSync("public/docs/scripts/join-log.soulfire-script.json", "utf8"),
  );
type Edge = ReturnType<typeof fixture>["edges"][number];
const validate = (graph: unknown) =>
  Effect.runSync(validateRecipe(graph, catalog));
/** Returns the message of the RecipeError that rejects the graph. */
const rejection = (graph: unknown) =>
  validateRecipe(graph, catalog).pipe(Effect.flip, Effect.runSync).message;
const withFirstEdge = (change: Partial<Edge>) => {
  const graph = fixture();
  const [first, ...rest] = graph.edges;
  return { ...graph, edges: [{ ...defined(first), ...change }, ...rest] };
};

test("a bot event supplies execution context while a data edge satisfies an action input", () => {
  assert.doesNotThrow(() => validate(fixture()));
  const graph = fixture();
  graph.edges.pop();
  assert.match(rejection(graph), /Missing required input/u);
});

test("graphs reject wrong port direction, missing nodes, and execution mixed with data", () => {
  for (const graph of [
    withFirstEdge({ sourceHandle: "in" }),
    withFirstEdge({ source: "missing" }),
    withFirstEdge({ sourceHandle: "username" }),
  ]) {
    assert.ok(rejection(graph));
  }
});

test("imports start paused and disallow ambiguous IDs or multiple input sources", () => {
  const active = { ...fixture(), paused: false };
  assert.ok(rejection(active));
  const duplicateNode = fixture();
  duplicateNode.nodes.push(defined(duplicateNode.nodes[0]));
  assert.match(rejection(duplicateNode), /Duplicate node/u);
  const duplicateEdge = fixture();
  duplicateEdge.edges.push({
    ...defined(duplicateEdge.edges[0]),
    id: "another",
  });
  assert.match(rejection(duplicateEdge), /Multiple sources/u);
});
