import { type Context, Effect } from "effect";
import { getOpenApiPageText, isOpenApiPage } from "@/lib/docs/openapi";
import { loadDocsSource } from "@/lib/source";
import {
  DocumentationError,
  DocumentationSource,
  documentationPageText,
  fullDocumentationText,
  type DocumentationPage,
} from "@/lib/content-workflows";
import { runWebsiteEffect } from "@/lib/effect-runtime";

const sourceFailure = (cause: unknown) =>
  DocumentationError.make({ operation: "source", cause });

const documentationSource: ContextShape = {
  pages: Effect.gen(function* () {
    const source = yield* loadDocsSource;
    return yield* Effect.try({
      try: () => source.getPages("en"),
      catch: sourceFailure,
    });
  }),
  openapi: (page) =>
    Effect.try({
      try: () => {
        if (!isOpenApiPage(page)) throw new Error("Not an OpenAPI page");
        return getOpenApiPageText(page);
      },
      catch: (cause) =>
        DocumentationError.make({ operation: "openapi", cause }),
    }),
};
type ContextShape = Context.Service.Shape<typeof DocumentationSource>;

/** The Markdown copy of one docs page. */
export function llmText(page: DocumentationPage) {
  return documentationPageText(page).pipe(
    Effect.provideService(DocumentationSource, documentationSource),
  );
}

export function getFullLLMText(signal?: AbortSignal) {
  return runWebsiteEffect(
    fullDocumentationText().pipe(
      Effect.provideService(DocumentationSource, documentationSource),
    ),
    signal,
  );
}
