import { Effect } from "effect";
import { DocumentationError } from "@/lib/content-workflows";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import { isLocale } from "@/lib/i18n";

type DocsMarkdownParams = { lang?: string; _splat?: string };
type DocsMarkdownContext = { params: DocsMarkdownParams; request: Request };

const markdownHeaders = { "Content-Type": "text/markdown; charset=utf-8" };

// The docs source and Markdown renderer load on demand, so other routes do
// not bundle them.
const importModule = <A>(load: () => Promise<A>) =>
  Effect.tryPromise({
    try: load,
    catch: (cause) => DocumentationError.make({ operation: "source", cause }),
  });

const findPage = Effect.fn("Docs.markdownPage")(function* ({
  lang,
  _splat,
}: DocsMarkdownParams) {
  if (lang && !isLocale(lang)) return undefined;
  const { loadDocsSource } = yield* importModule(() => import("@/lib/source"));
  const source = yield* loadDocsSource;
  const slugs = _splat?.split("/").filter(Boolean) ?? [];
  return source.getPage(slugs, isLocale(lang) ? lang : "en");
});

const notFoundResponse = () =>
  new Response("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

const markdownResponse = Effect.fn("Docs.markdownResponse")(function* (
  params: DocsMarkdownParams,
) {
  const page = yield* findPage(params);
  if (!page) return notFoundResponse();

  const { llmText } = yield* importModule(() => import("@/lib/get-llm-text"));
  const text = yield* llmText(page);
  return new Response(text, { headers: markdownHeaders });
});

/** Serves the Markdown copy of a docs page for `/docs.mdx` and `/docs/*.mdx`. */
export const docsMarkdownHandlers = {
  HEAD: ({ params, request }: DocsMarkdownContext) =>
    runWebsiteEffect(
      findPage(params).pipe(
        Effect.map((page) =>
          page
            ? new Response(null, { headers: markdownHeaders })
            : notFoundResponse(),
        ),
      ),
      request.signal,
    ),
  GET: ({ params, request }: DocsMarkdownContext) =>
    runWebsiteEffect(markdownResponse(params), request.signal),
};
