import { Context, Schema, Effect } from "effect";
import { replaceSdkReleaseTokens } from "./sdk-release";

export type DocumentationPage = {
  readonly data: {
    readonly description?: string | undefined;
    readonly getText?: ((mode: "processed") => Promise<string>) | undefined;
    readonly title?: string | undefined;
    readonly type?: string | undefined;
  };
  readonly slugs: string[];
  readonly url: string;
};

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class DocumentationError extends Schema.TaggedError<
  DocumentationError,
  { readonly brand: unique symbol }
>()("DocumentationError", {
  operation: Schema.Literals(["source", "page", "openapi", "search"]),
  cause: Schema.Unknown,
}) {
  override get message() {
    return "Unable to load documentation";
  }
}

/**
 * Loads a docs module on demand, so routes that do not need the docs source
 * or the Markdown renderer do not bundle them.
 */
export function importDocsModule<A>(load: () => Promise<A>) {
  return Effect.tryPromise({
    try: load,
    catch: (cause) => DocumentationError.make({ operation: "source", cause }),
  });
}

export class DocumentationSource extends Context.Service<
  DocumentationSource,
  {
    readonly pages: Effect.Effect<
      readonly DocumentationPage[],
      DocumentationError
    >;
    readonly openapi: (
      page: DocumentationPage,
    ) => Effect.Effect<string, DocumentationError>;
  }
>()("soulfiremc.com/lib/content-workflows/DocumentationSource") {}

export const documentationPageText = Effect.fn("Documentation.pageText")(
  function* (page: DocumentationPage) {
    if (page.data.type === "openapi") {
      const source = yield* DocumentationSource;
      return yield* source.openapi(page);
    }
    const title = page.data.title ?? page.slugs.at(-1) ?? "Docs";
    const introduction = `# ${title}\nURL: ${page.url}\n\n${page.data.description ?? ""}`;
    const getText = page.data.getText;
    if (!getText) return introduction;
    const processed = yield* Effect.tryPromise({
      try: () => getText("processed"),
      catch: (cause) => DocumentationError.make({ operation: "page", cause }),
    });
    // Processed markdown keeps the source text, so fill release placeholders
    // here as the rendered page does.
    return replaceSdkReleaseTokens(`${introduction}\n\n${processed}`);
  },
);

/**
 * Joins the guide pages into one text. Generated API reference pages are left
 * out: they repeat the OpenAPI spec and would make up most of the file.
 */
export const fullDocumentationText = Effect.fn("Documentation.fullText")(
  function* () {
    const source = yield* DocumentationSource;
    const pages = yield* source.pages;
    const guides = pages.filter((page) => page.data.type !== "openapi");
    const text = yield* Effect.forEach(guides, documentationPageText, {
      concurrency: 4,
    });
    return text.join("\n\n");
  },
);
