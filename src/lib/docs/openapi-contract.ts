import { Record as EffectRecord, Result, Schema } from "effect";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class MissingOpenApiSchema extends Schema.TaggedError<
  MissingOpenApiSchema,
  { readonly brand: unique symbol }
>()("MissingOpenApiSchema", { schemaName: Schema.String }) {
  override get message() {
    return `Missing OpenAPI schema: ${this.schemaName}`;
  }
}

const prefix = "#/components/schemas/";
const decodePointer = Schema.decodeResult(Schema.StringFromUriComponent);

/** Keep local schema references readable without expanding recursive schemas forever. */
export function referencedSchemas(
  contract: unknown,
  schemas: Record<string, unknown>,
) {
  return Result.gen(function* () {
    const result: Record<string, unknown> = {};
    const visited = new Set<object>();
    const pending: unknown[] = [contract];
    // Push children backwards so the stack visits them in document order.
    function pushChildren(children: readonly unknown[]) {
      for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
    }
    while (pending.length > 0) {
      const value = pending.pop();
      if (typeof value !== "object" || value === null || visited.has(value))
        continue;
      visited.add(value);
      if (Array.isArray(value)) {
        pushChildren(value);
        continue;
      }
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the visitor only walks JSON objects from the OpenAPI document
      const object = value as Record<string, unknown>;
      // Visit referenced schemas before siblings and preserve their order in the JSON.
      pushChildren(EffectRecord.values(object));
      const reference = object["$ref"];
      if (typeof reference === "string" && reference.startsWith(prefix)) {
        const name = (yield* decodePointer(reference.slice(prefix.length)))
          .replaceAll("~1", "/")
          .replaceAll("~0", "~");
        if (!EffectRecord.has(result, name)) {
          if (!EffectRecord.has(schemas, name))
            return yield* Result.fail(
              MissingOpenApiSchema.make({ schemaName: name }),
            );
          result[name] = schemas[name];
          pending.push(schemas[name]);
        }
      }
    }
    return result;
  });
}
