import { Record as EffectRecord, Effect, Schema } from "effect";
import { DocumentationError } from "@/lib/content-workflows";
import { referencedSchemas } from "./openapi-contract";
import { createOpenAPI } from "fumadocs-openapi/server";
import type { OpenAPIPageProps_Spec } from "fumadocs-openapi/ui";
import openApiDocument from "../../../public/sf-openapi.json" with { type: "json" };

export type OpenApiPageLike = {
  data: {
    description?: string | undefined;
    getOpenAPIPageProps: () => OpenAPIPageProps_Spec;
    title: string;
  };
  slugs: string[];
  url: string;
};

type OpenApiOperation = {
  operationId?: string;
  description?: string;
  parameters?: {
    description?: string;
    in?: string;
    name?: string;
    required?: boolean;
  }[];
  requestBody?: {
    content?: Record<string, unknown>;
    required?: boolean;
  };
  responses?: Record<
    string,
    {
      description?: string;
    }
  >;
  security?: unknown;
  summary?: string;
  tags?: string[];
};

type OpenApiSection = {
  content: string;
  operation?: OpenApiOperation;
  heading: string;
};

type OpenApiContentDocument = {
  components?: { schemas?: Record<string, unknown>; securitySchemes?: unknown };
  security?: unknown;
  paths?: Record<string, Record<string, unknown>>;
  webhooks?: Record<string, Record<string, unknown>>;
};

type OpenApiInput = Exclude<
  NonNullable<NonNullable<Parameters<typeof createOpenAPI>[0]>["input"]>,
  string[]
>;
type OpenApiInputDocument = Exclude<
  OpenApiInput[string],
  string | (() => unknown)
>;

/** Splits a service tag such as `MCAuthService` into `MC Auth Service`. */
export function formatOpenApiTagName(name: string) {
  return name
    .replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .replaceAll(/([A-Z]+)([A-Z][a-z])/gu, "$1 $2");
}

export const openapi = createOpenAPI({
  input: {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- fumadocs-openapi types the bundled document loosely; the API spec has this shape
    sf: {
      ...openApiDocument,
      // Fumadocs splits every capital letter, which turns `MC` into `M C`.
      // oxlint-disable-next-line oxc/no-map-spread -- the copies must not change the imported OpenAPI document
      tags: openApiDocument.tags.map((tag) => ({
        ...tag,
        "x-displayName": formatOpenApiTagName(tag.name),
      })),
    } as unknown as OpenApiInputDocument,
  },
});

export function isOpenApiPage(page: {
  type?: string | undefined;
  data: { title?: string | undefined };
  slugs: string[];
  url: string;
}): page is OpenApiPageLike {
  return (
    page.type === "openapi" &&
    typeof page.data.title === "string" &&
    "getOpenAPIPageProps" in page.data &&
    typeof page.data.getOpenAPIPageProps === "function"
  );
}

const openApiFailure = (cause: unknown) =>
  DocumentationError.make({ operation: "openapi", cause });

export const getOpenApiPageText = Effect.fn("OpenApi.pageText")(function* (
  page: OpenApiPageLike,
) {
  const { sections, document } = yield* Effect.try({
    try: () => getOpenApiSections(page),
    catch: openApiFailure,
  });
  const lines = [`# ${page.data.title}`, `URL: ${page.url}`];

  if (page.data.description) {
    lines.push("", cleanText(page.data.description));
  }

  for (const section of sections) {
    lines.push("", `## ${section.heading}`, "", section.content);
    if (section.operation) {
      const json = yield* encodeContract(section.operation, document).pipe(
        Effect.mapError(openApiFailure),
      );
      lines.push(
        "",
        "### Request, response, and authentication contracts",
        "",
        "```json",
        json,
        "```",
      );
    }
  }

  return lines.join("\n");
});

/**
 * The API page renders no element with a section ID, so search results link
 * to the page itself. The section heading stays searchable in the content.
 */
export function getOpenApiStructuredData(page: OpenApiPageLike) {
  const { sections } = getOpenApiSections(page);

  return {
    contents: sections.map((section) => ({
      content: [
        section.heading,
        section.content,
        section.operation?.operationId,
      ]
        .filter(Boolean)
        .join("\n\n"),
      heading: undefined,
    })),
    headings: [],
  };
}

function getOpenApiSections(page: OpenApiPageLike) {
  const props = page.data.getOpenAPIPageProps();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- fumadocs-openapi types the bundled document loosely; the API spec has this shape
  const document = props.payload.bundled as OpenApiContentDocument;
  const sections: OpenApiSection[] = [];

  for (const item of props.operations ?? []) {
    const pathItem = document.paths?.[item.path];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- fumadocs-openapi types the bundled document loosely; the API spec has this shape
    const operation = pathItem?.[item.method] as OpenApiOperation | undefined;

    sections.push({
      operation: operation ?? {},
      content: formatSectionContent(operation ?? {}),
      heading: `${item.method.toUpperCase()} ${item.path}`,
    });
  }

  for (const item of props.webhooks ?? []) {
    const pathItem = document.webhooks?.[item.name];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- fumadocs-openapi types the bundled document loosely; the API spec has this shape
    const operation = pathItem?.[item.method] as OpenApiOperation | undefined;

    sections.push({
      operation: operation ?? {},
      content: formatSectionContent(operation ?? {}),
      heading: `Webhook ${item.method.toUpperCase()} /${item.name}`,
    });
  }

  if (sections.length === 0)
    sections.push({
      content: page.data.description
        ? cleanText(page.data.description)
        : "Generated SoulFire API reference page.",
      heading: page.data.title,
    });
  return { sections, document };
}

const encodeContractJson = Schema.encodeEffect(
  Schema.fromJsonString(Schema.Unknown, { space: 2 }),
);

const encodeContract = Effect.fn("OpenApi.encodeContract")(function* (
  operation: OpenApiOperation,
  document: OpenApiContentDocument,
) {
  const contract = {
    security: operation.security ?? document.security,
    parameters: operation.parameters,
    requestBody: operation.requestBody,
    responses: operation.responses,
  };
  const schemas = yield* Effect.fromResult(
    referencedSchemas(contract, document.components?.schemas ?? {}),
  );
  return yield* encodeContractJson({
    ...contract,
    components: {
      securitySchemes: document.components?.securitySchemes,
      schemas,
    },
  });
});

function cleanText(value: string) {
  return value.replaceAll(/\s+/gu, " ").trim();
}

function formatSectionContent({
  description,
  parameters,
  requestBody,
  responses,
  summary,
  tags,
}: OpenApiOperation) {
  const lines: string[] = [];

  if (summary) {
    lines.push(cleanText(summary));
  }

  if (description && cleanText(description) !== cleanText(summary ?? "")) {
    lines.push(cleanText(description));
  }

  if (tags && tags.length > 0) {
    lines.push(`Tags: ${tags.join(", ")}`);
  }

  if (parameters && parameters.length > 0) {
    lines.push(
      `Parameters: ${parameters
        .map((parameter) => {
          const location = parameter.in ? `${parameter.in} ` : "";
          const name = parameter.name ?? "unnamed";
          const required = parameter.required ? "required" : "optional";
          const descriptionText = parameter.description
            ? `, ${cleanText(parameter.description)}`
            : "";

          return `${location}${name} (${required}${descriptionText})`;
        })
        .join("; ")}`,
    );
  }

  const contentTypes = EffectRecord.keys(requestBody?.content ?? {});
  if (contentTypes.length > 0) {
    lines.push(
      `Request body: ${contentTypes.join(", ")}${requestBody?.required ? " (required)" : ""}`,
    );
  }

  const responseEntries = EffectRecord.toEntries(responses ?? {});
  if (responseEntries.length > 0) {
    lines.push(
      `Responses: ${responseEntries
        .map(([status, response]) => {
          const descriptionText = response.description
            ? ` - ${cleanText(response.description)}`
            : "";

          return `${status}${descriptionText}`;
        })
        .join("; ")}`,
    );
  }

  return lines.join("\n\n");
}
