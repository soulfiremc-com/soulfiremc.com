import { docFileInfo, i18n, localizePath, locales } from "../src/lib/i18n";
import { SHOPS } from "../src/lib/accounts-data";
import { PROVIDERS as proxyProviders } from "../src/lib/proxies-data";
import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { docsRedirects } from "../src/lib/docs/redirects";
import { loader, type VirtualFile } from "fumadocs-core/source";
import type { Node as PageTreeNode } from "fumadocs-core/page-tree";
import GithubSlugger from "github-slugger";
import {
  type FileObject,
  printErrors,
  scanURLs,
  validateFiles,
} from "next-validate-link";
import { remark } from "remark";
import remarkMdx from "remark-mdx";
import { Effect, Schema } from "effect";
import { decodeDocsMeta } from "./lib/docs-meta";
import { printLine } from "./lib/output";
import { runMain } from "./lib/run-main";

const PUBLIC_DIR = path.join(process.cwd(), "public");
const DOCS_DIR = path.join(process.cwd(), "content", "docs");
const BLOG_DIR = path.join(process.cwd(), "content", "blog");
const REDIRECT_URLS = ["/demo-video", "/discord", "/donate", "/github"];

type AstNode = {
  alt?: string;
  children?: AstNode[];
  type?: string;
  value?: string;
};

type RouteFile = FileObject & {
  hashes: string[];
  populateKey: "blog/[slug]" | "docs/[[..._splat]]";
  routeValue: { slug: string | string[] };
};

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class ValidateLinksError extends Schema.TaggedError<
  ValidateLinksError,
  { readonly brand: unique symbol }
>()("ValidateLinksError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

const fail = (message: string) => ValidateLinksError.make({ message });

const toValidateLinksError = (cause: unknown) =>
  ValidateLinksError.make({
    message: cause instanceof Error ? cause.message : String(cause),
    cause,
  });

const tryPromise = <A>(run: () => PromiseLike<A>) =>
  Effect.tryPromise({ try: run, catch: toValidateLinksError });

const readText = (filePath: string) =>
  tryPromise(() => readFile(filePath, "utf8"));

const readDocsMeta = (filePath: string) =>
  readText(filePath).pipe(
    Effect.flatMap((text) =>
      Effect.try({
        try: () => decodeDocsMeta(text),
        catch: toValidateLinksError,
      }),
    ),
  );

const checkLinks = Effect.fn("checkLinks")(function* () {
  yield* checkNavigation();
  const files = yield* getFiles();
  const publicUrls = yield* getPublicUrls();

  const scanned = yield* tryPromise(() =>
    scanURLs({
      preset: "tanstack-start",
      populate: {
        "docs/[[..._splat]]": files
          .filter((file) => file.populateKey === "docs/[[..._splat]]")
          .map((file) => ({
            value: { _splat: file.routeValue.slug },
            hashes: file.hashes,
          })),
        "blog/[slug]": files
          .filter((file) => file.populateKey === "blog/[slug]")
          .map((file) => ({
            value: file.routeValue,
            hashes: file.hashes,
          })),
      },
    }),
  );

  for (const url of [
    ...publicUrls,
    ...REDIRECT_URLS,
    ...[...docsRedirects.keys()].map((slug) => `/docs/${slug}`),
  ]) {
    scanned.urls.set(url, {});
  }

  for (const file of files)
    if (file.url) scanned.urls.set(file.url, { hashes: file.hashes });
  for (const locale of locales)
    for (const sourcePath of [
      "/",
      "/download",
      "/pricing",
      "/get-accounts",
      "/get-proxies",
      ...SHOPS.map((shop) => `/get-accounts/${shop.slug}`),
      ...proxyProviders.map((provider) => `/get-proxies/${provider.slug}`),
    ])
      scanned.urls.set(localizePath(sourcePath, locale), {});

  for (const [slug, destination] of docsRedirects) {
    if (
      destination.startsWith("/docs/") &&
      !files.some((file) => file.url === destination)
    ) {
      return yield* fail(
        `Broken documentation redirect: ${slug} -> ${destination}`,
      );
    }
  }

  const results = yield* tryPromise(() =>
    validateFiles(files, {
      scanned,
      markdown: {
        components: {
          Card: { attributes: ["href"] },
        },
      },
      checkRelativePaths: "as-url",
    }),
  );
  return yield* Effect.sync(() => {
    printErrors(results, true);
  });
});

const checkNavigation = Effect.fn("checkNavigation")(function* () {
  const metadataFiles = yield* walkFiles(DOCS_DIR, (filePath) =>
    /^meta(?:\.(en|de|pl|ru))?\.json$/u.test(path.basename(filePath)),
  );
  for (const filePath of metadataFiles) {
    const metadata = yield* readDocsMeta(filePath);
    if (!metadata.pages) continue;
    const directory = path.dirname(filePath);
    const index = metadata.pagesIndex ?? "index";
    if (!metadata.root && metadata.pages.includes(index)) {
      return yield* fail(
        `Section overview must be its collapsible heading, not a child: ${filePath}`,
      );
    }
    if (metadata.pagesIndex) {
      const indexPath = path.resolve(directory, metadata.pagesIndex);
      const matches = yield* Effect.all(
        [
          Effect.isSuccess(tryPromise(() => access(`${indexPath}.mdx`))),
          Effect.isSuccess(tryPromise(() => access(`${indexPath}.md`))),
        ],
        { concurrency: "unbounded" },
      );
      if (!matches.some(Boolean)) {
        return yield* fail(`Missing section overview in ${filePath}`);
      }
    }
    const entries = yield* tryPromise(() => readdir(path.dirname(filePath)));
    for (const page of metadata.pages) {
      // Fumadocs expands virtual sources and rest entries at load time.
      if (page.startsWith("...")) continue;
      if (
        !entries.includes(page) &&
        !entries.includes(`${page}.mdx`) &&
        !entries.includes(`${page}.md`)
      ) {
        return yield* fail(`Missing sidebar entry ${page} in ${filePath}`);
      }
    }
  }

  const pageFiles = yield* walkMdxFiles(DOCS_DIR);
  const files: VirtualFile[] = pageFiles.map((filePath) => ({
    type: "page",
    path: toPosixPath(path.relative(DOCS_DIR, filePath)),
    // Ownership and URL checks need file paths, not compiled MDX content.
    data: { title: path.basename(filePath, ".mdx") },
  }));
  for (const filePath of metadataFiles) {
    files.push({
      type: "meta",
      path: toPosixPath(path.relative(DOCS_DIR, filePath)),
      data: yield* readDocsMeta(filePath),
    });
  }
  const source = loader({ baseUrl: "/docs", i18n, source: { files } });
  const visible = new Set<string>();
  function collect(nodes: PageTreeNode[]): string | undefined {
    for (const node of nodes) {
      const page =
        node.type === "page"
          ? node
          : node.type === "folder"
            ? node.index
            : undefined;
      if (page) {
        if (visible.has(page.url)) {
          return `Duplicate sidebar page: ${page.url}`;
        }
        visible.add(page.url);
      }
      if (node.type === "folder") {
        const duplicate = collect(node.children);
        if (duplicate) return duplicate;
      }
    }
    return undefined;
  }
  for (const locale of locales) {
    const duplicate = collect(source.getPageTree(locale).children);
    if (duplicate) return yield* fail(duplicate);
  }
  for (const page of source.getLanguages().flatMap(({ pages }) => pages)) {
    if (!visible.has(page.url)) {
      return yield* fail(
        `Documentation page is missing from the sidebar: ${page.url}`,
      );
    }
  }
  return yield* Effect.sync(() => {
    printLine(
      `Checked sidebar ownership for ${pageFiles.length} documentation pages.`,
    );
  });
});

const getFiles = Effect.fn("getFiles")(function* () {
  const [docsFiles, blogFiles] = yield* Effect.all(
    [getDocsFiles(), getBlogFiles()],
    { concurrency: "unbounded" },
  );

  return [...docsFiles, ...blogFiles];
});

const getPublicUrls = Effect.fn("getPublicUrls")(function* () {
  const files = yield* walkFiles(PUBLIC_DIR);

  return files.map(
    (filePath) => `/${toPosixPath(path.relative(PUBLIC_DIR, filePath))}`,
  );
});

const getDocsFiles = Effect.fn("getDocsFiles")(function* () {
  const files = yield* walkMdxFiles(DOCS_DIR);

  return yield* Effect.forEach(
    files,
    (filePath) =>
      readText(filePath).pipe(
        Effect.map((content): RouteFile => {
          const slugs = getDocsSlugs(filePath);

          return {
            path: filePath,
            content,
            url: localizePath(toDocsUrl(slugs), docFileInfo(filePath).locale),
            hashes: getHeadings(content),
            populateKey: "docs/[[..._splat]]",
            routeValue: { slug: slugs },
          };
        }),
      ),
    { concurrency: "unbounded" },
  );
});

const getBlogFiles = Effect.fn("getBlogFiles")(function* () {
  const files = yield* walkMdxFiles(BLOG_DIR);

  return yield* Effect.forEach(
    files,
    (filePath) =>
      readText(filePath).pipe(
        Effect.map((content): RouteFile => {
          const slug = getBlogSlug(filePath);

          return {
            path: filePath,
            content,
            url: `/blog/${slug}`,
            hashes: getHeadings(content),
            populateKey: "blog/[slug]",
            routeValue: { slug },
          };
        }),
      ),
    { concurrency: "unbounded" },
  );
});

function getHeadings(content: string): string[] {
  const tree = remark().use(remarkMdx).parse(content);
  const slugger = new GithubSlugger();
  const headings: string[] = [];

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- remark returns an mdast Root, which is the AstNode shape this walker reads
  walk(tree as AstNode, (node) => {
    if (node.type !== "heading") {
      return;
    }

    const text = getNodeText(node).trim();
    if (text.length === 0) {
      return;
    }

    const explicit = /\s*\[#([^\]]+)\]$/u.exec(text);
    headings.push(explicit?.[1] ?? slugger.slug(text));
  });

  return headings;
}

function getNodeText(node: AstNode): string {
  if (typeof node.value === "string") {
    return node.value;
  }

  if (typeof node.alt === "string") {
    return node.alt;
  }

  if (!Array.isArray(node.children)) {
    return "";
  }

  return node.children.map((child) => getNodeText(child)).join("");
}

function walk(node: AstNode, visit: (node: AstNode) => void) {
  visit(node);

  if (!Array.isArray(node.children)) {
    return;
  }

  for (const child of node.children) {
    walk(child, visit);
  }
}

function getDocsSlugs(filePath: string): string[] {
  return docFileInfo(toPosixPath(path.relative(DOCS_DIR, filePath))).slugs;
}

function getBlogSlug(filePath: string): string {
  return toPosixPath(path.relative(BLOG_DIR, filePath)).replace(/\.mdx$/u, "");
}

function toDocsUrl(slugs: string[]): string {
  return slugs.length === 0 ? "/docs" : `/docs/${slugs.join("/")}`;
}

function toPosixPath(value: string): string {
  return value.split(path.sep).join("/");
}

function walkMdxFiles(dir: string) {
  return walkFiles(dir, (filePath) => filePath.endsWith(".mdx"));
}

const walkFiles: (
  dir: string,
  predicate?: (filePath: string) => boolean,
) => Effect.Effect<string[], ValidateLinksError> = Effect.fn("walkFiles")(
  function* (
    dir: string,
    predicate: (filePath: string) => boolean = () => true,
  ) {
    const entries = yield* tryPromise(() =>
      readdir(dir, { withFileTypes: true }),
    );
    const nested = yield* Effect.forEach(
      entries,
      (entry) => {
        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
          return walkFiles(fullPath, predicate);
        }

        if (entry.isFile() && predicate(fullPath)) {
          return Effect.succeed([fullPath]);
        }

        return Effect.succeed([]);
      },
      { concurrency: "unbounded" },
    );

    return nested.flat().toSorted();
  },
);

runMain(checkLinks());
