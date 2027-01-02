import { Effect } from "effect";
import { createGetUrl, loader } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";
import { openapiSource } from "fumadocs-openapi/server";
import { blog, docs } from "@/lib/collections";
import { DocumentationError } from "@/lib/content-workflows";
import { cacheSuccess } from "@/lib/effect-cache";
import { openapi } from "@/lib/docs/openapi";
import { i18n, docFileInfo, type Locale } from "@/lib/i18n";
import { docsNavigationPlugin } from "@/lib/docs/navigation";

const docsUrl = createGetUrl("/docs", i18n);

const createDocsSource = Effect.tryPromise({
  try: () =>
    openapiSource(openapi, {
      baseDir: "openapi/(generated)",
      meta: {
        folderStyle: "separator",
      },
      groupBy: "tag",
    }),
  catch: (cause) => DocumentationError.make({ operation: "source", cause }),
}).pipe(
  Effect.map((openapiFiles) =>
    loader(
      {
        docs: docs.toFumadocsSource(),
        openapi: openapiFiles,
      },
      {
        baseUrl: "/docs",
        i18n,
        url: (slugs, locale) =>
          docsUrl(slugs, slugs[0] === "openapi" ? "en" : locale),
        plugins: [
          docsNavigationPlugin(),
          lucideIconsPlugin(),
          openapi.loaderPlugin(),
        ],
      },
    ),
  ),
  Effect.withSpan("Docs.source"),
);

/**
 * The docs source. Loading starts once and later runs reuse it. A failed load
 * is not kept, so the next request tries again.
 */
export const loadDocsSource = cacheSuccess(createDocsSource);

export const blogSource = loader({
  baseUrl: "/blog",
  source: blog.toFumadocsSource(),
});

export const docContentLocale = (path: string) =>
  Effect.fromResult(docFileInfo(path)).pipe(
    Effect.mapBoth({
      onFailure: (cause) =>
        DocumentationError.make({ operation: "page", cause }),
      onSuccess: (file) => file.locale,
    }),
  );

/** Fallback pages must not appear as translated alternatives. */
export const getDocsLanguages = Effect.fn("Docs.languages")(function* (
  slugs: string[],
) {
  const source = yield* loadDocsSource;
  const languages: Locale[] = [];
  for (const locale of i18n.languages) {
    const page = source.getPage(slugs, locale);
    if (page && (yield* docContentLocale(page.path)) === locale)
      languages.push(locale);
  }
  return languages;
});
