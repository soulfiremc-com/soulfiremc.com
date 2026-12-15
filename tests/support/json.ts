import { Schema } from "effect";

const json = Schema.fromJsonString(Schema.Unknown);
const jsonRecord = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown),
);

/** Parses JSON text of any shape. */
export const decodeJsonEffect = Schema.decodeUnknownEffect(json);

/** Encodes a value as JSON text, like `JSON.stringify`. */
export const encodeJsonEffect = Schema.encodeUnknownEffect(json);

/** Parses JSON text that must contain an object. */
export const decodeJsonRecordEffect = Schema.decodeUnknownEffect(jsonRecord);
