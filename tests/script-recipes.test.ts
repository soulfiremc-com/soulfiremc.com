import { strict as assert } from "node:assert";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Schema } from "effect";
import {
  NodeCatalog,
  recipeSchema,
  validateRecipe,
} from "../scripts/lib/script-recipes";
import { effectTest } from "./effect-test";
import { defined } from "./support/defined";
import { readText } from "./support/files";

const catalog = readText("public/docs/node-catalog.json").pipe(
  Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(NodeCatalog))),
  Effect.map(({ nodes }) => nodes),
);
/** Decodes a fresh copy of the join-log recipe, so a test can change it. */
const fixture = readText(
  "public/docs/scripts/join-log.soulfire-script.json",
).pipe(
  Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(recipeSchema))),
);
type Edge = (typeof recipeSchema.Type)["edges"][number];
/** Returns the message of the RecipeError that rejects the graph. */
const rejection = (graph: unknown) =>
  catalog.pipe(
    Effect.flatMap((nodes) =>
      validateRecipe(graph, nodes).pipe(
        Effect.flip,
        Effect.map((error) => error.message),
      ),
    ),
  );
const withFirstEdge = (change: Partial<Edge>) =>
  fixture.pipe(
    Effect.map((graph) => {
      const [first, ...rest] = graph.edges;
      return { ...graph, edges: [{ ...defined(first), ...change }, ...rest] };
    }),
  );
const options = { layer: NodeServices.layer };

effectTest(
  "a bot event supplies execution context while a data edge satisfies an action input",
  () =>
    Effect.gen(function* () {
      // A rejected recipe fails the test.
      const recipe = yield* fixture;
      const nodes = yield* catalog;
      yield* validateRecipe(recipe, nodes);
      const graph = yield* fixture;
      graph.edges.pop();
      const message = yield* rejection(graph);
      assert.match(message, /Missing required input/u);
    }),
  options,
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
  options,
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
  options,
);
