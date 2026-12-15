/** Parse the literal factory-call DSL used by Java node metadata, not arbitrary Java. */
import { Result, Schema } from "effect";
import { scriptError, type ScriptError } from "./script-error";
import { itemAt } from "../../src/lib/item-at";

export const metadataItem = (items: ArrayLike<string>, index: number) =>
  itemAt(items, index).pipe(
    Result.mapError((error) => scriptError(error.message)),
  );

const decodeJavaString = Schema.decodeUnknownResult(
  Schema.fromJsonString(Schema.String),
);
const decodeJson = Schema.decodeUnknownResult(
  Schema.fromJsonString(Schema.Unknown),
);
export type JavaCall = { name: string; args: string[] };

export function splitArguments(
  source: string,
): Result.Result<string[], ScriptError> {
  return Result.gen(function* () {
    const result: string[] = [];
    let start = 0;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let index = 0; index < source.length; index++) {
      const char = source[index];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === "(") depth++;
      else if (char === ")") depth--;
      else if (char === "," && depth === 0) {
        result.push(source.slice(start, index).trim());
        start = index + 1;
      }
      if (depth < 0)
        return yield* Result.fail(
          scriptError("Unbalanced Java metadata expression"),
        );
    }
    if (quoted || depth !== 0)
      return yield* Result.fail(
        scriptError("Incomplete Java metadata expression"),
      );
    const last = source.slice(start).trim();
    if (last) result.push(last);
    if (result.some((arg) => !arg))
      return yield* Result.fail(scriptError("Empty Java metadata argument"));
    return result;
  });
}

export function parseCall(
  source: string,
): Result.Result<JavaCall, ScriptError> {
  return Result.gen(function* () {
    const match = /^([\w.]+)\(([\s\S]*)\)$/u.exec(source.trim());
    if (!match)
      return yield* Result.fail(
        scriptError(`Unsupported metadata call: ${source}`),
      );
    return {
      name: yield* metadataItem(match, 1),
      args: yield* splitArguments(yield* metadataItem(match, 2)),
    };
  });
}

export function builderCalls(
  source: string,
): Result.Result<JavaCall[], ScriptError> {
  return Result.gen(function* () {
    const calls: JavaCall[] = [];
    let rest = source.trim();
    while (rest) {
      const start = /^\.(\w+)\(/u.exec(rest);
      if (!start)
        return yield* Result.fail(
          scriptError(`Unsupported metadata builder: ${rest}`),
        );
      let depth = 1;
      let quoted = false;
      let escaped = false;
      let end = start[0].length;
      for (; end < rest.length && depth > 0; end++) {
        const char = rest[end];
        if (quoted) {
          if (escaped) escaped = false;
          else if (char === "\\") escaped = true;
          else if (char === '"') quoted = false;
        } else if (char === '"') quoted = true;
        else if (char === "(") depth++;
        else if (char === ")") depth--;
      }
      if (depth || quoted)
        return yield* Result.fail(
          scriptError("Incomplete metadata builder call"),
        );
      calls.push({
        name: yield* metadataItem(start, 1),
        args: yield* splitArguments(rest.slice(start[0].length, end - 1)),
      });
      rest = rest.slice(end).trim();
    }
    return calls;
  });
}

export function javaString(
  source: string | undefined,
): Result.Result<string, ScriptError> {
  return Result.gen(function* () {
    if (source === undefined || !/^"(?:[^"\\]|\\.)*"$/su.test(source)) {
      return yield* Result.fail(
        scriptError(`Expected a literal Java string: ${source}`),
      );
    }
    return yield* decodeJavaString(source).pipe(
      Result.mapError((e) => scriptError(e.message)),
    );
  });
}

export type NodePort = {
  id: string;
  name: string;
  type: string;
  description: string;
  required: boolean;
  defaultValue?: unknown;
  multiInput?: boolean;
};

function descriptor(
  source: string | undefined,
): Result.Result<string, ScriptError> {
  return Result.gen(function* () {
    if (source === undefined)
      return yield* Result.fail(scriptError("Missing port type descriptor"));
    if (/^PortType\.\w+$/u.test(source)) return source.slice(9).toLowerCase();
    const { name, args } = yield* parseCall(source);
    const factory = name.replace(/^TypeDescriptor\./u, "");
    if (factory === "typeVar" && args.length === 1)
      return yield* javaString(args[0]);
    if (factory === "simple" && args.length === 1)
      return yield* descriptor(args[0]);
    const collections: Record<string, string> = {
      list: "list",
      listOf: "list",
      set: "set",
      setOf: "set",
      map: "map",
      mapOf: "map",
      collection: "collection",
      collectionOf: "collection",
    };
    const collection = collections[factory];
    if (!collection || args.length !== (collection === "map" ? 2 : 1)) {
      return yield* Result.fail(
        scriptError(`Unsupported type descriptor: ${source}`),
      );
    }
    return `${collection}<${(yield* Result.all(args.map((arg) => descriptor(arg)))).join(", ")}>`;
  });
}

export function parsePort(
  source: string,
  constants: Record<string, string>,
): Result.Result<NodePort, ScriptError> {
  return Result.gen(function* () {
    const { name, args } = yield* parseCall(source);
    const factory = name.replace(/^PortDefinition\./u, "");
    if (!name.startsWith("PortDefinition."))
      return yield* Result.fail(scriptError(`Unknown port factory: ${name}`));
    const standard = {
      execIn: {
        id: "in",
        name: "In",
        type: "exec",
        description: "Execution input",
      },
      execOut: {
        id: "out",
        name: "Out",
        type: "exec",
        description: "Execution output",
      },
      botIn: {
        id: "bot",
        name: "Bot",
        type: "bot",
        description: "Optional override of the bot in execution context",
      },
    };
    if (factory in standard) {
      if (args.length > 0)
        return yield* Result.fail(
          scriptError(`Unexpected arguments for ${name}`),
        );
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the in check above proves the factory is a key of standard
      return { ...standard[factory as keyof typeof standard], required: false };
    }
    const factories = new Set([
      "input",
      "output",
      "inputWithDefault",
      "multiInput",
      "listInput",
      "listOutput",
      "setInput",
      "setOutput",
      "genericInput",
      "genericOutput",
      "genericListInput",
      "genericListOutput",
      "genericSetInput",
      "genericSetOutput",
      "genericCollectionInput",
      "genericCollectionOutput",
    ]);
    if (
      !factories.has(factory) ||
      args.length !== (factory === "inputWithDefault" ? 5 : 4)
    ) {
      return yield* Result.fail(
        scriptError(`Unsupported port definition: ${source}`),
      );
    }
    const portId = yield* metadataItem(args, 0);
    const id = portId.startsWith("StandardPorts.exec(")
      ? `exec_${yield* javaString((yield* parseCall(portId)).args[0])}`
      : portId.startsWith("StandardPorts.")
        ? constants[portId.slice(14)]
        : yield* javaString(portId);
    if (!id)
      return yield* Result.fail(scriptError(`Unknown port ID: ${portId}`));
    let type = yield* descriptor(args[2]);
    const rawDefault =
      factory === "inputWithDefault" ? yield* javaString(args[3]) : "";
    if (/list/iu.test(factory)) type = `list<${type}>`;
    else if (/set/iu.test(factory)) type = `set<${type}>`;
    else if (/collection/iu.test(factory)) type = `collection<${type}>`;
    return {
      id,
      name: yield* javaString(args[1]),
      type,
      description: yield* javaString(args.at(-1)),
      required: /input$/iu.test(factory) && factory !== "multiInput",
      ...(rawDefault !== ""
        ? {
            defaultValue: yield* decodeJson(rawDefault).pipe(
              Result.mapError((e) => scriptError(e.message)),
            ),
          }
        : {}),
      ...(factory === "multiInput" ? { multiInput: true } : {}),
    };
  });
}
