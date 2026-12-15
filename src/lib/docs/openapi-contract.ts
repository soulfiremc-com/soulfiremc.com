import { Record as EffectRecord } from "effect";
/** Keep local schema references readable without expanding recursive schemas forever. */
export function referencedSchemas(
  contract: unknown,
  schemas: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const visited = new Set<object>();
  function visit(value: unknown) {
    if (typeof value !== "object" || value === null || visited.has(value))
      return;
    visited.add(value);
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item);
      }
      return;
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the visitor only walks JSON objects from the OpenAPI document
    const object = value as Record<string, unknown>;
    const reference = object["$ref"];
    if (
      typeof reference === "string" &&
      reference.startsWith("#/components/schemas/")
    ) {
      const name = decodeURIComponent(reference.slice(21))
        .replaceAll("~1", "/")
        .replaceAll("~0", "~");
      if (!EffectRecord.has(result, name)) {
        if (!EffectRecord.has(schemas, name))
          // oxlint-disable-next-line effect-native/no-throw -- An incomplete OpenAPI document cannot be serialized as a valid contract.
          throw new Error(`Missing OpenAPI schema: ${name}`);
        result[name] = schemas[name];
        visit(schemas[name]);
      }
    }
    for (const item of EffectRecord.values(object)) visit(item);
  }
  visit(contract);
  return result;
}
