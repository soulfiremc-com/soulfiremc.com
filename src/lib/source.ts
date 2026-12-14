import { Effect } from "effect";
import { loader, multiple } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";
import { openapiPlugin, openapiSource } from "fumadocs-openapi/server";
import { blog, docs } from "@/lib/collections";
import { DocumentationError } from "@/lib/content-workflows";
import { cacheSuccess } from "@/lib/effect-cache";
import { openapi } from "@/lib/docs/openapi";
import { i18n, docFileInfo } from "@/lib/i18n";
import { docsNavigationPlugin } from "@/lib/docs/navigation";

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
      // oxlint-disable-next-line typescript/no-deprecated -- passing a source record to loader() is a separate migration
      multiple({
        docs: docs.toFumadocsSource(),
        openapi: openapiFiles,
      }),
      {
        baseUrl: "/docs",
        i18n,
        // oxlint-disable-next-line typescript/no-deprecated -- loaderPlugin() needs the createOpenAPI() setup, which this site does not use yet
        plugins: [docsNavigationPlugin(), lucideIconsPlugin(), openapiPlugin()],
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

/** Fallback pages must not appear as translated alternatives. */
export const getDocsLanguages = Effect.fn("Docs.languages")(function* (
  slugs: string[],
) {
  const source = yield* loadDocsSource;
  return i18n.languages.filter((locale) => {
    const page = source.getPage(slugs, locale);
    return page && docFileInfo(page.path).locale === locale;
  });
});
