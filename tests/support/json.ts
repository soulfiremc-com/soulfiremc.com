import { Schema } from "effect";

const json = Schema.fromJsonString(Schema.Unknown);
const jsonRecord = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown),
);

/** Encodes a value as JSON text, like `JSON.stringify`. */
export const encodeJsonEffect = Schema.encodeUnknownEffect(json);

/** Parses JSON text that must contain an object. */
export const decodeJsonRecordEffect = Schema.decodeUnknownEffect(jsonRecord);

/**
 * Parses JSON text that must contain an object, and throws when it does not.
 * Use it only where the test cannot yield, such as a recursive file walk.
 */
// oxlint-disable-next-line effecttsgo/schema-sync -- the i18n meta.json walk and the plain provider-i18n test decode files outside any Effect body
export const decodeJsonRecord = Schema.decodeUnknownSync(jsonRecord);
