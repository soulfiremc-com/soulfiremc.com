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
const fixtureText = readFileSync(
  "public/docs/scripts/join-log.soulfire-script.json",
  "utf8",
);
/** Decodes a fresh copy of the join-log recipe, so a test can change it. */
const fixture = Schema.decodeEffect(Schema.fromJsonString(recipeSchema))(
  fixtureText,
);
type Edge = (typeof recipeSchema.Type)["edges"][number];
/** Returns the message of the RecipeError that rejects the graph. */
const rejection = (graph: unknown) =>
  validateRecipe(graph, catalog).pipe(
    Effect.flip,
    Effect.map((error) => error.message),
  );
const withFirstEdge = (change: Partial<Edge>) =>
  Effect.map(fixture, (graph) => {
    const [first, ...rest] = graph.edges;
    return { ...graph, edges: [{ ...defined(first), ...change }, ...rest] };
  });

effectTest(
  "a bot event supplies execution context while a data edge satisfies an action input",
  () =>
    Effect.gen(function* () {
      // A rejected recipe fails the test.
      const recipe = yield* fixture;
      yield* validateRecipe(recipe, catalog);
      const graph = yield* fixture;
      graph.edges.pop();
      const message = yield* rejection(graph);
      assert.match(message, /Missing required input/u);
    }),
);

effectTest(
  "graphs reject wrong port direction, missing nodes, and execution mixed with data",
  () =>
    Effect.gen(function* () {
      for (const change of [
        { sourceHandle: "in" },
        { source: "missing" },
        { sourceHandle: "username" },
      ]) {
        const graph = yield* withFirstEdge(change);
        const message = yield* rejection(graph);
        assert.ok(message);
      }
    }),
);

effectTest(
  "imports start paused and disallow ambiguous IDs or multiple input sources",
  () =>
    Effect.gen(function* () {
      const recipe = yield* fixture;
      const activeMessage = yield* rejection({ ...recipe, paused: false });
      assert.ok(activeMessage);
      const duplicateNode = yield* fixture;
      duplicateNode.nodes.push(defined(duplicateNode.nodes[0]));
      const nodeMessage = yield* rejection(duplicateNode);
      assert.match(nodeMessage, /Duplicate node/u);
      const duplicateEdge = yield* fixture;
      duplicateEdge.edges.push({
        ...defined(duplicateEdge.edges[0]),
        id: "another",
      });
      const edgeMessage = yield* rejection(duplicateEdge);
      assert.match(edgeMessage, /Multiple sources/u);
    }),
);
