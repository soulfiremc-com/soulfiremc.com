import {
  Console,
  Effect,
  FileSystem,
  Path,
  Record as EffectRecord,
} from "effect";
import { sdkRepository, sdkRevision, sdkSource } from "./sdk-source";
import { checkOnly, docsOutput } from "./lib/docs-output";
import {
  builderCalls,
  javaString,
  parsePort,
  type NodePort,
} from "./lib/java-metadata";
import { runMain } from "./lib/run-main";
import {
  encodeJson,
  encodePrettyJson,
  scriptError,
  trySync,
} from "./lib/script-error";
import { itemAt } from "../src/lib/item-at";

type Node = {
  type: string;
  name: string;
  category: string;
  description: string;
  trigger: boolean;
  expensive: boolean;
  keywords: string[];
  inputs: NodePort[];
  outputs: NodePort[];
  source: string;
};

type NodeSource = { className: string; file: string; source: string };

/** Reads the registered node classes and the Java sources that describe them. */
const readNodeSources = Effect.fn("readNodeSources")(function* (
  checkout: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const scriptDir = path.join(
    checkout,
    "mod/src/main/java/com/soulfiremc/server/script",
  );
  const nodesDir = path.join(scriptDir, "nodes");
  const registry = yield* fs.readFileString(
    path.join(nodesDir, "NodeRegistry.java"),
  );
  const registered = [...registry.matchAll(/register\((\w+)\.METADATA,/gu)].map(
    (match) => itemAt(match, 1),
  );
  if (registered.length === 0 || new Set(registered).size !== registered.length)
    return yield* scriptError("Invalid node registry");
  const files = (yield* fs.readDirectory(nodesDir, { recursive: true })).filter(
    (file) => file.endsWith(".java"),
  );
  const nodes = yield* Effect.forEach(
    registered,
    (className) =>
      Effect.gen(function* () {
        const filename = files.find(
          (file) =>
            file.endsWith(`/${className}.java`) || file === `${className}.java`,
        );
        if (!filename)
          return yield* scriptError(`Missing node source: ${className}`);
        const file = path.join(nodesDir, filename);
        const source = yield* fs.readFileString(file);
        return { className, file: path.relative(checkout, file), source };
      }),
    { concurrency: 4 },
  );
  return {
    nodes,
    standardPorts: yield* fs.readFileString(
      path.join(scriptDir, "StandardPorts.java"),
    ),
    categoryRegistry: yield* fs.readFileString(
      path.join(scriptDir, "CategoryRegistry.java"),
    ),
  };
});

/** Parses the registered nodes and categories. Throws on unsupported metadata. */
function parseNodeMetadata({
  nodes: sources,
  standardPorts,
  categoryRegistry,
}: {
  nodes: readonly NodeSource[];
  standardPorts: string;
  categoryRegistry: string;
}) {
  const constants = EffectRecord.fromEntries(
    [...standardPorts.matchAll(/String (\w+) = ("[^"]+")/gu)].map((match) => {
      const name = match[1];
      if (name === undefined) throw new Error("Invalid StandardPorts constant");
      return [name, javaString(match[2])] as const;
    }),
  );
  const categories = [
    ...categoryRegistry.matchAll(
      /(\w+) = register\(\s*NodeCategory.of\("([^"]+)", "([^"]+)"/gu,
    ),
  ].map((match) => ({
    constant: itemAt(match, 1),
    id: itemAt(match, 2),
    name: itemAt(match, 3),
  }));
  const nodes: Node[] = sources.map(({ className, file, source }) => {
    const metadata =
      /METADATA\s*=\s*NodeMetadata.builder\(\)([\s\S]*?)\.build\(\);/u.exec(
        source,
      );
    if (!metadata) throw new Error(`Missing metadata: ${className}`);
    const node: Node = {
      type: "",
      name: "",
      category: "",
      description: "",
      trigger: false,
      expensive: false,
      keywords: [],
      inputs: [],
      outputs: [],
      source: `${sdkRepository}/blob/${sdkRevision}/${file}`,
    };
    for (const call of builderCalls(itemAt(metadata, 1))) {
      switch (call.name) {
        case "type": {
          node.type = javaString(call.args[0]);
          break;
        }
        case "displayName": {
          node.name = javaString(call.args[0]);
          break;
        }
        case "description": {
          node.description = javaString(call.args[0]);
          break;
        }
        case "category": {
          const category = categories.find(
            (item) => call.args[0] === `CategoryRegistry.${item.constant}`,
          );
          if (!category) throw new Error(`Unknown category in ${className}`);
          node.category = category.id;
          break;
        }
        case "addInputs": {
          node.inputs.push(
            ...call.args.map((arg) => parsePort(arg, constants)),
          );
          break;
        }
        case "addOutputs": {
          node.outputs.push(
            ...call.args.map((arg) => parsePort(arg, constants)),
          );
          break;
        }
        case "isTrigger": {
          node.trigger = call.args[0] === "true";
          break;
        }
        case "isExpensive": {
          node.expensive = call.args[0] === "true";
          break;
        }
        case "keywords":
        case "addKeywords": {
          // Search aliases, such as names from earlier releases.
          node.keywords.push(
            ...[...call.args.join(",").matchAll(/"(?:[^"\\]|\\.)*"/gu)].map(
              (match) => javaString(match[0]),
            ),
          );
          break;
        }
        case "icon":
        case "color":
        case "supportsMuting":
        case "blocksThread": {
          break;
        }
        default: {
          throw new Error(`Unsupported metadata field: ${call.name}`);
        }
      }
    }
    if (!node.type || !node.name || !node.category || !node.description)
      throw new Error(`Incomplete metadata: ${className}`);
    for (const ports of [node.inputs, node.outputs]) {
      if (new Set(ports.map((port) => port.id)).size !== ports.length)
        throw new Error(`Duplicate port: ${className}`);
    }
    return node;
  });
  if (new Set(nodes.map((node) => node.type)).size !== nodes.length)
    throw new Error("Duplicate node type");
  return { categories, nodes };
}

const codeCell = (value: string) =>
  value.replaceAll("|", String.raw`\|`).replaceAll("\n", " ");
const escape = (value: string) =>
  codeCell(value)
    .replaceAll(/\s*—\s*/gu, "; ")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const aliases = (node: Node) => {
  const names = [...new Set(node.keywords)].filter(
    (keyword) => keyword.toLowerCase() !== node.name.toLowerCase(),
  );
  return names.length > 0
    ? `\n\nAlso called: ${names.map((name) => escape(name)).join(", ")}.`
    : "";
};
/** Formats an input default as a JSON code cell. */
const defaultCell = (value: unknown) =>
  encodeJson(value).pipe(Effect.map((json) => `\`${codeCell(json)}\``));
const portsTable = Effect.fn("portsTable")(function* (
  ports: NodePort[],
  input: boolean,
) {
  if (ports.length === 0) return "None.";
  const rows = yield* Effect.forEach(
    ports,
    (port) =>
      Effect.gen(function* () {
        const requirement = !input
          ? ""
          : `${port.defaultValue !== undefined ? yield* defaultCell(port.defaultValue) : port.required ? "Required" : "Optional"} | `;
        return `| \`${port.id}\` (${escape(port.name)}) | \`${codeCell(port.type)}\` | ${requirement}${escape(port.description)}${port.multiInput ? " Multi-input collection is not implemented by the reactive engine." : ""} |`;
      }),
    { concurrency: 1 },
  );
  return `| Port | Type | ${input ? "Required / default" : "Description"} |${input ? " Description |" : ""}\n| --- | --- | --- |${input ? " --- |" : ""}\n${rows.join("\n")}`;
});
const nodeSection = Effect.fn("nodeSection")(function* (node: Node) {
  const inputs = yield* portsTable(node.inputs, true);
  const outputs = yield* portsTable(node.outputs, false);
  return `## ${node.name}\n\n\`${node.type}\`${node.trigger ? " (trigger)" : ""}${node.expensive ? " (expensive operation)" : ""}\n\n${escape(node.description)}${aliases(node)}\n\n**Inputs**\n\n${inputs}\n\n**Outputs**\n\n${outputs}\n\n[Implementation](${node.source})`;
});
const generateNodeReference = Effect.fn("generateNodeReference")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const checkout = yield* sdkSource();
  const sources = yield* readNodeSources(checkout);
  const { categories, nodes } = yield* trySync(() =>
    parseNodeMetadata(sources),
  );
  const categoryPages = categories
    .map((category) => ({
      category,
      slug: category.id.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-"),
      items: nodes
        .filter((node) => node.category === category.id)
        .toSorted((a, b) => a.name.localeCompare(b.name, "en")),
    }))
    .filter((page) => page.items.length > 0);
  const outputDir = path.resolve(
    "content/docs/(main)/(automation)/scripting/node-reference",
  );
  // One page per category keeps each page short enough to scan. Remove pages
  // for categories that no longer exist before writing the new set.
  if (!checkOnly) yield* fs.remove(outputDir, { recursive: true, force: true });
  const generatedNote = `Generated from the [pinned SoulFire source](${sdkRepository}/tree/${sdkRevision}). Regenerate these pages with \`bun run generate-node-reference\`.`;
  yield* docsOutput(
    path.join(outputDir, "index.mdx"),
    `---\ntitle: Node reference\ndescription: Built-in node IDs, input defaults, output ports, and source links.\nicon: Workflow\n---\n\nThis snapshot contains ${nodes.length} built-in nodes in ${categoryPages.length} categories. Plugins can add other nodes. The connected server's palette is authoritative for its installed version.\n\nInput defaults are JSON values. An execution wire selects when an action runs. A data wire supplies a value. An optional bot input overrides the bot in execution context. Read [execution and data](/docs/scripting/execution-and-data) before wiring a graph.\n\nThe SDK and node reference use the [documented source baseline](/docs/sdk/compatibility). ${generatedNote}\n\n## Categories\n\n${categoryPages.map((page) => `- [${page.category.name}](/docs/scripting/node-reference/${page.slug}): ${page.items.length} ${page.items.length === 1 ? "node" : "nodes"}`).join("\n")}\n`,
  );
  for (const page of categoryPages) {
    const sections = yield* Effect.forEach(page.items, nodeSection, {
      concurrency: 1,
    });
    yield* docsOutput(
      path.join(outputDir, `${page.slug}.mdx`),
      `---\ntitle: ${page.category.name}\ndescription: Inputs, outputs, and defaults of the ${page.items.length} built-in ${page.items.length === 1 ? "node" : "nodes"} in the ${page.category.name} category.\n---\n\n${generatedNote}\n\n${sections.join("\n\n")}\n`,
    );
  }
  const metaPages = categoryPages.map((page) => page.slug);
  const folderTitles = {
    "": "Node reference",
    ".de": "Knotenreferenz",
    ".pl": "Dokumentacja węzłów",
    ".ru": "Справочник узлов",
  };
  for (const [suffix, title] of EffectRecord.toEntries(folderTitles)) {
    yield* docsOutput(
      path.join(outputDir, `meta${suffix}.json`),
      `${yield* encodePrettyJson({ title, defaultOpen: false, pages: metaPages })}\n`,
    );
  }
  yield* docsOutput(
    path.resolve("public/docs/node-catalog.json"),
    `${yield* encodePrettyJson({ revision: sdkRevision, categories, nodes })}\n`,
  );
  return yield* Console.log(
    `Generated ${nodes.length} nodes and ${categories.length} categories.`,
  );
});

runMain(generateNodeReference());
