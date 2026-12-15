import {
  formatLocaleDate,
  isLocale,
  localizePath,
  localizeHref,
  type Locale,
} from "@/lib/i18n";
import { useLocale, useT } from "@/lib/i18n-react";
import { DateTime, Effect, Schema } from "effect";
import { discordEmbedScript } from "@/lib/discord-embed";
import {
  createFileRoute,
  Link,
  notFound,
  redirect,
} from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { staticFunctionMiddleware } from "@tanstack/start-static-server-functions";
import type { SerializedPageTree } from "fumadocs-core/source/client";
import { useFumadocsLoader } from "fumadocs-core/source/client";
import type { OpenAPIPageProps_Spec } from "fumadocs-openapi/ui";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { ViewOptionsPopover } from "fumadocs-ui/layouts/docs/page";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from "fumadocs-ui/page";
import { type ComponentProps, lazy, Suspense, use } from "react";
import { EnderDashSponsor } from "@/components/enderdash-sponsor";
import { docsClient } from "@/lib/collections";
import { DocumentationError } from "@/lib/content-workflows";
import {
  type RouteControl,
  routeRequest,
  runWebsiteEffect,
} from "@/lib/effect-runtime";
import { serverEffect } from "@/lib/server-effect";
import { Feedback } from "@/components/feedback";
import { LLMCopyButton } from "@/components/page-actions";
import { setDocsContentPreloader } from "@/lib/docs/hydration";
import { docsLinkTarget } from "@/lib/docs/link-target";
import { isOpenApiPage } from "@/lib/docs/openapi";
import { docsRedirects } from "@/lib/docs/redirects";
import { getBaseLayoutOptions } from "@/lib/layout-options";
import { translate } from "@/lib/messages";
import { getDocsPageImage } from "@/lib/og";
import {
  createBreadcrumbStructuredData,
  createStructuredDataGraph,
  createWebPageStructuredData,
  getCanonicalLinks,
  getPageMeta,
  withSiteName,
  jsonLdScript,
} from "@/lib/seo";
import {
  docContentLocale,
  getDocsLanguages,
  loadDocsSource,
} from "@/lib/source";
import { getMDXComponents } from "@/mdx-components";

// Only API reference pages need the OpenAPI UI and its Markdown renderer, so
// keep them out of the chunk that every docs page loads.
const loadAPIPage = () => import("@/components/api-page");
const APIPage = lazy(() =>
  runWebsiteEffect(
    routeRequest(loadAPIPage).pipe(
      Effect.map((module) => ({ default: module.APIPage })),
    ),
  ),
);

const docsSlugsInputSchema = Schema.String.pipe(Schema.Array, Schema.mutable);

type BaseDocsLoaderData = {
  locale: Locale;
  contentLocale: Locale;
  languages: Locale[];
  description?: string | undefined;
  imageUrl: string;
  pageTree: SerializedPageTree;
  title: string;
  url: string;
};

type DocsPageLoaderData = BaseDocsLoaderData & {
  githubUrl: string;
  lastModified?: string | undefined;
  markdownUrl: string;
  path: string;
  type: "docs";
};

type OpenApiPageLoaderData = BaseDocsLoaderData & {
  markdownUrl: string;
  props: OpenAPIPageProps_Spec;
  type: "openapi";
};

type DocsLoaderData = DocsPageLoaderData | OpenApiPageLoaderData;

const loadDocsPage = Effect.fn("Docs.page")(function* (
  locale: Locale,
  slugs: string[],
) {
  const source = yield* loadDocsSource;
  const page = source.getPage(slugs, locale);
  if (!page) return undefined;

  const pageTree = yield* Effect.tryPromise({
    try: () => source.serializePageTree(source.getPageTree(locale)),
    catch: (cause) => DocumentationError.make({ operation: "page", cause }),
  });
  const contentLocale = yield* docContentLocale(page.path);
  const languages = yield* getDocsLanguages(slugs);
  const title = page.data.title;
  const imageUrl = getDocsPageImage(page, contentLocale).url;

  if (isOpenApiPage(page)) {
    return {
      type: "openapi",
      locale,
      contentLocale,
      languages,
      description: page.data.description,
      imageUrl,
      markdownUrl: `${page.url}.mdx`,
      pageTree,
      props: page.data.getOpenAPIPageProps(),
      title,
      url: page.url,
    } as const;
  }

  return {
    type: "docs",
    locale,
    contentLocale,
    languages,
    description: page.data.description,
    githubUrl: `https://github.com/soulfiremc-com/soulfiremc.com/blob/main/content/docs/${page.path}`,
    imageUrl,
    lastModified: page.data.lastModified?.toISOString(),
    markdownUrl: `${page.url}.mdx`,
    path: page.path,
    pageTree,
    title,
    url: page.url,
  } as const;
});

const serverLoader = createServerFn({
  method: "GET",
})
  .validator(Schema.toStandardSchemaV1(docsSlugsInputSchema))
  .middleware([staticFunctionMiddleware])
  .handler(
    serverEffect(([locale, ...slugs]: typeof docsSlugsInputSchema.Type) =>
      isLocale(locale)
        ? loadDocsPage(locale, slugs).pipe(
            Effect.filterOrFail(
              (data) => data !== undefined,
              () => notFound(),
            ),
          )
        : Effect.fail(notFound()),
    ),
  );

setDocsContentPreloader((path) => docsClient.getPage(path)?.preload());

export const Route = createFileRoute("/{-$lang}/docs/$")({
  loader: ({ params }) =>
    runWebsiteEffect(
      Effect.gen(function* () {
        const locale = isLocale(params.lang) ? params.lang : "en";
        const slugs = params._splat?.split("/").filter(Boolean) ?? [];
        const key = params._splat?.replaceAll(/^\/+|\/+$/gu, "") ?? "";
        const destination = docsRedirects.get(key);

        if (destination) {
          return yield* Effect.fail<RouteControl>(
            redirect({
              href: localizePath(destination, locale),
              statusCode: 301,
            }),
          );
        }

        const data = (yield* routeRequest(() =>
          serverLoader({ data: [locale, ...slugs] }),
        )) as DocsLoaderData;

        // Load the page module before rendering, so client navigation does
        // not suspend on an empty page.
        yield* routeRequest((): Promise<unknown> =>
          data.type === "docs"
            ? Promise.resolve(docsClient.getPage(data.path)?.preload())
            : loadAPIPage(),
        );

        return data;
      }),
    ),
  head: ({ loaderData, params }) => {
    // A missing page keeps the root noindex and gets no canonical or preview.
    if (!loaderData) return { meta: [] };
    const routeLocale = isLocale(params.lang) ? params.lang : "en";
    const title = withSiteName(loaderData.title);
    const description =
      loaderData.description ??
      (loaderData.type === "openapi"
        ? `Request and response reference for the ${loaderData.title} endpoint in the SoulFire API.`
        : translate(loaderData.contentLocale, "docs.metaDescription"));
    const path = localizePath(loaderData.url, loaderData.contentLocale);
    const docsPath = localizePath("/docs", loaderData.contentLocale);
    const imageUrl = loaderData.imageUrl;

    return {
      meta: [
        ...getPageMeta({
          locale: loaderData.contentLocale,
          title,
          description,
          path,
          imageUrl,
          imageAlt: loaderData.title,
        }),
        // An English page served under /de, /pl, or /ru duplicates the English
        // original. Keep the copy out of search results but follow its links.
        ...(routeLocale === loaderData.contentLocale
          ? []
          : [{ name: "robots", content: "noindex, follow" }]),
      ],
      links: getCanonicalLinks(
        path,
        loaderData.contentLocale,
        loaderData.languages,
      ),
      scripts: [
        ...discordEmbedScript({
          title,
          description,
          url: new URL(path, "https://soulfiremc.com").href,
          label: "Read guide",
          images: [new URL(imageUrl, "https://soulfiremc.com").href],
          links: [
            {
              label: "Download SoulFire",
              url: "https://soulfiremc.com/download",
            },
          ],
        }),
        jsonLdScript(
          createStructuredDataGraph([
            createWebPageStructuredData({
              path,
              title,
              description,
              imageUrl,
              withBreadcrumb: true,
            }),
            createBreadcrumbStructuredData(path, [
              {
                name: translate(loaderData.contentLocale, "nav.home"),
                path: localizePath("/", loaderData.contentLocale),
              },
              {
                name: translate(loaderData.contentLocale, "nav.docs"),
                path: docsPath,
              },
              ...(path !== docsPath ? [{ name: loaderData.title, path }] : []),
            ]),
          ]),
        ),
      ],
    };
  },
  component: DocsPageRoute,
});

function DocsMarkdownContent({
  page,
}: {
  page: Pick<
    DocsPageLoaderData,
    | "contentLocale"
    | "description"
    | "githubUrl"
    | "lastModified"
    | "markdownUrl"
    | "path"
    | "title"
  >;
}) {
  const content = docsClient.getPage(page.path);
  // oxlint-disable-next-line effect-native/no-throw -- A missing MDX module must reach the React render error boundary.
  if (!content) throw new Error(`Unknown docs page: ${page.path}`);
  const { toc } = use(content.load());
  const MdxContent = content.body;

  return (
    <DocsPage
      toc={toc}
      tableOfContent={{
        style: "clerk",
        // Expose the side table of contents as a navigation landmark.
        container: { role: "navigation", "aria-labelledby": "toc-title" },
      }}
      // Keep previous and next right after the page, before the sponsor.
      footer={{ children: <DocsSponsor /> }}
    >
      <DocsPageHeader
        title={page.title}
        description={page.description}
        contentLocale={page.contentLocale}
        markdownUrl={page.markdownUrl}
        githubUrl={page.githubUrl}
      />
      <DocsBody lang={page.contentLocale} data-docs-content-path={page.path}>
        <MdxContent components={docsMdxComponents} />
      </DocsBody>
      {page.lastModified && <LastUpdated date={page.lastModified} />}
      <Feedback />
    </DocsPage>
  );
}

function DocsPageRoute() {
  const locale = useLocale();
  const page = useFumadocsLoader<DocsLoaderData>(Route.useLoaderData());

  return (
    <DocsLayout tree={page.pageTree} {...getBaseLayoutOptions(locale)}>
      <Suspense>
        {page.type === "openapi" ? (
          <DocsPage full>
            {/* APIPage renders the operation description as Markdown below
                the endpoint, so a page description here would repeat it. */}
            <DocsPageHeader
              title={page.title}
              contentLocale={page.contentLocale}
              markdownUrl={page.markdownUrl}
            />
            <DocsBody lang={page.contentLocale}>
              <APIPage {...page.props} />
            </DocsBody>
            <DocsPageFooter />
          </DocsPage>
        ) : (
          <DocsMarkdownContent page={page} />
        )}
      </Suspense>
    </DocsLayout>
  );
}

function DocsPageHeader({
  title,
  description,
  contentLocale,
  markdownUrl,
  githubUrl,
}: {
  title: string;
  description?: string | undefined;
  contentLocale: Locale;
  markdownUrl: string;
  githubUrl?: string;
}) {
  const locale = useLocale();
  const t = useT();
  return (
    <div className="flex flex-col gap-2 border-b pb-6" lang={contentLocale}>
      <DocsTitle>{title}</DocsTitle>
      <DocsDescription className="mb-2.5">{description}</DocsDescription>
      {contentLocale !== locale && (
        <p className="text-sm text-fd-muted-foreground" lang={locale}>
          {t("docs.thisGuideIsAvailableInEnglish")}
        </p>
      )}
      <div className="flex flex-row flex-wrap items-center gap-2 pt-2">
        <LLMCopyButton markdownUrl={markdownUrl} />
        <ViewOptionsPopover
          markdownUrl={markdownUrl}
          {...(githubUrl === undefined ? {} : { githubUrl })}
          // Point AI chats at the Markdown copy. It is shorter to read, and a
          // fixed URL keeps the server and browser links the same.
          pageUrl={new URL(markdownUrl, "https://soulfiremc.com").href}
        />
      </div>
    </div>
  );
}

function DocsSponsor() {
  return <EnderDashSponsor placement="docs-footer" className="mt-4" />;
}

function DocsPageFooter() {
  return (
    <>
      <Feedback />
      <DocsSponsor />
    </>
  );
}

function LastUpdated({ date }: { date: Date | string | number }) {
  const locale = useLocale();
  const t = useT();
  return (
    <p className="text-sm text-fd-muted-foreground">
      {t("docs.lastUpdatedOn")}{" "}
      <time
        dateTime={DateTime.formatIso(DateTime.makeUnsafe(date))}
        suppressHydrationWarning
      >
        {formatLocaleDate(date, locale)}
      </time>
    </p>
  );
}

/**
 * Keep docs links inside the router so they preload, and localize links to
 * other site pages. Defined once so React keeps the same link components
 * across renders.
 */
function DocsLink({ href, target, ...props }: ComponentProps<"a">) {
  const locale = useLocale();
  if (href?.split("#")[0]?.startsWith("/docs")) {
    return (
      <Link
        {...docsLinkTarget(href, locale)}
        {...(target === undefined ? {} : { target })}
        {...props}
      />
    );
  }
  return (
    // oxlint-disable-next-line jsx-a11y/anchor-has-content -- the link text arrives through the spread props
    <a
      href={href === undefined ? href : localizeHref(href, locale)}
      target={target}
      {...props}
    />
  );
}

const docsMdxComponents = getMDXComponents({ a: DocsLink });
