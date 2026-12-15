import { runWebsiteEffect, routeRequest } from "@/lib/effect-runtime";
import { Effect } from "effect";
import type * as PageTree from "fumadocs-core/page-tree";
import { createFromSource } from "fumadocs-core/search/server";
import { DocumentationError } from "@/lib/content-workflows";
import { cacheSuccess } from "@/lib/effect-cache";
import type { Locale } from "@/lib/i18n";
import { replaceSdkReleaseTokens } from "@/lib/sdk-release";

type SearchStructuredData = {
  contents: { content: string; heading: string | undefined }[];
  headings: { content: string; id: string }[];
};

function hasStructuredData(
  data: unknown,
): data is { structuredData: SearchStructuredData } {
  return (
    typeof data === "object" &&
    data !== null &&
    "structuredData" in data &&
    // Lazy pages expose an async reader here; their data comes from `load()`.
    typeof data.structuredData === "object" &&
    data.structuredData !== null
  );
}

function hasStructuredDataLoader(
  data: unknown,
): data is { load: () => Promise<{ structuredData?: SearchStructuredData }> } {
  return (
    typeof data === "object" &&
    data !== null &&
    "load" in data &&
    typeof data.load === "function"
  );
}

// These sections only list links to other pages. Their short link labels
// outrank the pages they point to, so search leaves them out.
const navigationSectionIds = new Set([
  "related-pages",
  "next-step",
  "next-steps",
]);

export function withoutNavigationSections(
  structuredData: SearchStructuredData,
): SearchStructuredData {
  return {
    ...structuredData,
    contents: structuredData.contents.filter(
      (item) =>
        item.heading === undefined || !navigationSectionIds.has(item.heading),
    ),
  };
}

/** Structured data keeps source text, so fill SDK release placeholders. */
function withSdkRelease(
  structuredData: SearchStructuredData,
): SearchStructuredData {
  return {
    ...structuredData,
    contents: structuredData.contents.map((item) => ({
      ...item,
      content: replaceSdkReleaseTokens(item.content),
    })),
  };
}

/**
 * Map each page URL to the sidebar folders above it, so search results use
 * the same localized section names as the sidebar. The tree root and the
 * page's own folder name are left out, because every result shares the root
 * and a folder's index page already shows its own title.
 */
export function getSidebarBreadcrumbs(
  tree: PageTree.Root,
): Map<string, string[]> {
  const breadcrumbs = new Map<string, string[]>();

  function collect(nodes: PageTree.Node[], parents: string[]) {
    // A separator names the pages below it, like the generated API groups.
    let current = parents;
    for (const node of nodes) {
      if (node.type === "separator") {
        current =
          typeof node.name === "string" && node.name
            ? [...parents, node.name]
            : parents;
      } else if (node.type === "page") {
        if (!breadcrumbs.has(node.url)) breadcrumbs.set(node.url, current);
      } else {
        if (node.index && !breadcrumbs.has(node.index.url)) {
          breadcrumbs.set(node.index.url, current);
        }
        collect(
          node.children,
          typeof node.name === "string" && node.name
            ? [...current, node.name]
            : current,
        );
      }
    }
  }

  collect(tree.children, []);
  return breadcrumbs;
}

const searchFailure = (cause: unknown) =>
  DocumentationError.make({ operation: "search", cause });

const createSearchAPI = Effect.fn("Docs.searchAPI")(function* (locale: Locale) {
  const [{ getOpenApiStructuredData, isOpenApiPage }, { loadDocsSource }] =
    yield* Effect.all(
      [
        Effect.tryPromise({
          try: () => import("@/lib/docs/openapi"),
          catch: searchFailure,
        }),
        Effect.tryPromise({
          try: () => import("@/lib/source"),
          catch: searchFailure,
        }),
      ],
      { concurrency: "unbounded" },
    );

  const source = yield* loadDocsSource;
  const breadcrumbs = getSidebarBreadcrumbs(source.getPageTree(locale));
  return createFromSource(
    { ...source, getPages: () => source.getPages(locale) },
    {
      // Search ranks by relevance only. A sort index adds about a quarter to
      // the static index that every visitor downloads when opening search.
      sort: { enabled: false },
      buildIndex: (page) => {
        const searchIndex = (
          structuredData: SearchStructuredData | undefined,
        ) => {
          if (!structuredData) {
            return Effect.fail(
              searchFailure(
                new Error(
                  `Cannot build search index for docs page without structured data: ${page.url}`,
                ),
              ),
            );
          }

          return Effect.succeed({
            breadcrumbs: breadcrumbs.get(page.url) ?? [],
            ...(page.data.description === undefined
              ? {}
              : { description: page.data.description }),
            id: page.url,
            structuredData: withSdkRelease(
              withoutNavigationSections(structuredData),
            ),
            title: page.data.title,
            url: page.url,
          });
        };

        const pageData: unknown = page.data;
        if (isOpenApiPage(page)) {
          return runWebsiteEffect(searchIndex(getOpenApiStructuredData(page)));
        }
        if (hasStructuredData(pageData)) {
          return runWebsiteEffect(searchIndex(pageData.structuredData));
        }
        if (hasStructuredDataLoader(pageData)) {
          return runWebsiteEffect(
            routeRequest(() => pageData.load()).pipe(
              Effect.flatMap(({ structuredData }) =>
                searchIndex(structuredData),
              ),
            ),
          );
        }
        return runWebsiteEffect(searchIndex(undefined));
      },
    },
  );
});

// Each search API keeps its built index. Only created APIs are kept, so a
// failed source load retries on the next request.
const searchAPIs = {
  en: cacheSuccess(createSearchAPI("en")),
  de: cacheSuccess(createSearchAPI("de")),
  pl: cacheSuccess(createSearchAPI("pl")),
  ru: cacheSuccess(createSearchAPI("ru")),
} satisfies Record<Locale, unknown>;

/** The static search index for one locale. */
export const docsSearchIndex = Effect.fn("Docs.searchIndex")(function* (
  locale: Locale,
) {
  const searchAPI = yield* searchAPIs[locale];
  return yield* Effect.tryPromise({
    try: () => searchAPI.staticGET(),
    catch: searchFailure,
  });
});
