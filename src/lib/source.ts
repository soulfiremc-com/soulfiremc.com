import { Effect } from "effect";
import { loader, multiple } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";
import { openapiPlugin, openapiSource } from "fumadocs-openapi/server";
import { blog, docs } from "@/lib/collections";
import { DocumentationError } from "@/lib/content-workflows";
import { openapi } from "@/lib/docs/openapi";
import { i18n, docFileInfo } from "@/lib/i18n";
import { docsNavigationPlugin } from "@/lib/docs/navigation";

function createDocsSource() {
  return openapiSource(openapi, {
    baseDir: "openapi/(generated)",
    meta: {
      folderStyle: "separator",
    },
    groupBy: "tag",
  }).then((openapiFiles) =>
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
  );
}

let cachedSource: undefined | ReturnType<typeof createDocsSource>;

export function getSource() {
  cachedSource ??= createDocsSource();
  return cachedSource;
}

/** The docs source as an Effect. Loading starts once and later runs reuse it. */
export const loadDocsSource = Effect.tryPromise({
  try: () => getSource(),
  catch: (cause) => DocumentationError.make({ operation: "source", cause }),
});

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
