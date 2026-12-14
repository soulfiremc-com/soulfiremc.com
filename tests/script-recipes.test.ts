import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { Effect, Schema } from "effect";
import {
  recipeSchema,
  validateRecipe,
  type CatalogNode,
} from "../scripts/lib/script-recipes";
import { effectTest } from "./effect-test";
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
/** Returns the message of the RecipeError that rejects the graph. */
const rejection = (graph: unknown) =>
  validateRecipe(graph, catalog).pipe(
    Effect.flip,
    Effect.map((error) => error.message),
  );
const withFirstEdge = (change: Partial<Edge>) => {
  const graph = fixture();
  const [first, ...rest] = graph.edges;
  return { ...graph, edges: [{ ...defined(first), ...change }, ...rest] };
};

effectTest(
  "a bot event supplies execution context while a data edge satisfies an action input",
  () =>
    Effect.gen(function* () {
      // A rejected recipe fails the test.
      yield* validateRecipe(fixture(), catalog);
      const graph = fixture();
      graph.edges.pop();
      assert.match(yield* rejection(graph), /Missing required input/u);
    }),
);

effectTest(
  "graphs reject wrong port direction, missing nodes, and execution mixed with data",
  () =>
    Effect.gen(function* () {
      for (const graph of [
        withFirstEdge({ sourceHandle: "in" }),
        withFirstEdge({ source: "missing" }),
        withFirstEdge({ sourceHandle: "username" }),
      ]) {
        assert.ok(yield* rejection(graph));
      }
    }),
);

effectTest(
  "imports start paused and disallow ambiguous IDs or multiple input sources",
  () =>
    Effect.gen(function* () {
      const active = { ...fixture(), paused: false };
      assert.ok(yield* rejection(active));
      const duplicateNode = fixture();
      duplicateNode.nodes.push(defined(duplicateNode.nodes[0]));
      assert.match(yield* rejection(duplicateNode), /Duplicate node/u);
      const duplicateEdge = fixture();
      duplicateEdge.edges.push({
        ...defined(duplicateEdge.edges[0]),
        id: "another",
      });
      assert.match(yield* rejection(duplicateEdge), /Multiple sources/u);
    }),
);
