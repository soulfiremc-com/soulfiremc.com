import { Schema } from "effect";

/**
 * The fumadocs `meta.json` fields that the documentation uses.
 */
const DocsMeta = Schema.Struct({
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  icon: Schema.optional(Schema.String),
  root: Schema.optional(Schema.Union([Schema.Boolean, Schema.String])),
  pages: Schema.String.pipe(Schema.Array, Schema.mutable, Schema.optional),
  pagesIndex: Schema.optional(Schema.String),
  defaultOpen: Schema.optional(Schema.Boolean),
  collapsible: Schema.optional(Schema.Boolean),
});

/**
 * Parses the text of a fumadocs `meta.json` file.
 */
export const decodeDocsMeta = Schema.decodeUnknownEffect(
  Schema.fromJsonString(DocsMeta),
);
