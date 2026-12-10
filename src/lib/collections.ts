import { DateTime, Option, Schema } from "effect";
import { defineCollections, defineDocs } from "fumadocs-mdx/macro";

// Client components import the content clients from here, so this module must
// stay free of server-only sources like the OpenAPI spec in `@/lib/source`.

const frontmatterFields = {
  title: Schema.String,
  description: Schema.optional(Schema.String),
  icon: Schema.optional(Schema.String),
  full: Schema.optional(Schema.Boolean),
  _openapi: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
};
const calendarDate = Schema.String.check(
  Schema.makeFilter((value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return "Invalid calendar date";
    const date = DateTime.make(`${value}T00:00:00Z`);
    return (
      (Option.isSome(date) &&
        DateTime.formatIsoDateUtc(date.value) === value) ||
      "Invalid calendar date"
    );
  }),
);

export const docs = defineDocs({
  dir: "content/docs",
  docs: {
    lastModified: true,
    schema: Schema.toStandardSchemaV1(
      Schema.Struct({
        ...frontmatterFields,
        sidebarTitle: Schema.optional(
          Schema.String.check(Schema.isMinLength(1)),
        ),
      }),
    ),
    postprocess: {
      extractLinkReferences: true,
    },
  },
});

// Blog listings read structured data for reading times, so posts load upfront.
export const blog = defineCollections({
  type: "doc",
  dir: "content/blog",
  async: false,
  schema: Schema.toStandardSchemaV1(
    Schema.Struct({
      ...frontmatterFields,
      author: Schema.String,
      date: Schema.optional(Schema.Union([calendarDate, Schema.Date])),
      tags: Schema.String.pipe(Schema.Array, Schema.mutable, Schema.optional),
      cover: Schema.optional(Schema.String),
    }),
  ),
});

export const docsClient = docs.client();
export const blogClient = blog.client();
