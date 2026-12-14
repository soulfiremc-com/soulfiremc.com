import { locales, localizePath, splitLocalePath } from "../src/lib/i18n.ts";
import { createHash } from "node:crypto";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { Schema, Effect } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { fromCrossJSON, type SerovalNode, toJSONAsync } from "seroval";
import { type Plugin, preview, type ViteBuilder } from "vite";
import { printLine } from "./lib/output.ts";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class StaticDocsError extends Schema.TaggedError<
  StaticDocsError,
  { readonly brand: unique symbol }
>()("StaticDocsError", { cause: Schema.Unknown }) {}

export const docsMetadataFunctionId = "docs-metadata";

export function docsFunctionId(options: {
  filename: string;
  functionName: string;
}) {
  if (
    options.filename
      .replaceAll("\\", "/")
      .endsWith("/routes/{-$lang}/docs/$.tsx") &&
    options.functionName === "serverLoader_createServerFn_handler"
  ) {
    return docsMetadataFunctionId;
  }
  return undefined;
}

const fail = (message: string) =>
  StaticDocsError.make({ cause: new Error(message) });

const listFiles: (
  directory: string,
) => Effect.Effect<string[], StaticDocsError> = Effect.fn("listFiles")(
  function* (directory: string) {
    const entries = yield* Effect.tryPromise({
      try: () => readdir(directory, { withFileTypes: true }),
      catch: (cause) => StaticDocsError.make({ cause }),
    });
    const files = yield* Effect.forEach(
      entries,
      (entry) => {
        const path = join(directory, entry.name);
        return entry.isDirectory() ? listFiles(path) : Effect.succeed([path]);
      },
      { concurrency: "unbounded" },
    );
    return files.flat();
  },
);

const encodeJson = (value: unknown) =>
  Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(value).pipe(
    Effect.mapError((cause) => StaticDocsError.make({ cause })),
  );

const encodeSlugs = (slugs: readonly string[]) =>
  Schema.encodeEffect(Schema.String.pipe(Schema.Array, Schema.fromJsonString))(
    slugs,
  ).pipe(Effect.mapError((cause) => StaticDocsError.make({ cause })));

const toSerovalJson = (value: unknown) =>
  Effect.tryPromise({
    try: () => toJSONAsync(value),
    catch: (cause) => StaticDocsError.make({ cause }),
  });

const writeSnapshot = Effect.fn("writeSnapshot")(function* (
  origin: string,
  output: string,
  page: string,
) {
  const { path: absolute, locale } = splitLocalePath(
    `/${page.slice(0, -".html".length)}`,
  );
  const path = absolute.slice(1);
  const slugs =
    path === "docs"
      ? []
      : path
          .slice("docs/".length)
          .split("/")
          .map((segment) => decodeURIComponent(segment));
  const data = [locale, ...slugs];
  const payload = yield* toSerovalJson({ data });
  const url = new URL(`/_serverFn/${docsMetadataFunctionId}`, origin);
  const encodedPayload = yield* encodeJson(payload);
  url.searchParams.set("payload", encodedPayload);

  // The request scope closes a rejected response body.
  const body: unknown = yield* Effect.scoped(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient.pipe(
        Effect.map(HttpClient.withScope),
      );
      const result = yield* client.get(url, {
        headers: {
          "x-tsr-serverfn": "true",
          accept: "application/json",
          origin: new URL(origin).origin,
          "sec-fetch-site": "same-origin",
        },
      });
      if (
        result.status < 200 ||
        result.status >= 300 ||
        !result.headers["content-type"]?.includes("application/json")
      ) {
        return yield* fail(
          `Metadata request failed for /${path}: ${result.status}`,
        );
      }
      return yield* result.json;
    }),
  ).pipe(
    Effect.timeout("30 seconds"),
    Effect.mapError((cause) =>
      Schema.is(StaticDocsError)(cause)
        ? cause
        : StaticDocsError.make({ cause }),
    ),
  );

  const response = yield* Effect.try({
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TanStack serializes server function results as Seroval JSON.
    try: () => fromCrossJSON(body as SerovalNode, {}),
    catch: (cause) => StaticDocsError.make({ cause }),
  });
  if (
    !response ||
    typeof response !== "object" ||
    ("error" in response && response.error !== undefined) ||
    !("result" in response) ||
    !response.result
  ) {
    return yield* fail(`Cannot snapshot docs metadata for /${path}`);
  }
  // Match the cache key of the pinned staticFunctionMiddleware.
  // Slugs are string arrays, so no object-key sorting is needed.
  const hash = (yield* encodeSlugs(data))
    .replaceAll(/[/\\?%*:|"<>]/gu, "-")
    .replaceAll(/\s+/gu, "_");
  const key = yield* Effect.try({
    try: () =>
      createHash("sha1")
        .update(`${docsMetadataFunctionId}__${hash}`)
        .digest("hex"),
    catch: (cause) => StaticDocsError.make({ cause }),
  });
  const destination = join(output, "__tsr/staticServerFnCache", `${key}.json`);
  const serialized = yield* toSerovalJson(response);
  const json = yield* encodeJson(serialized);
  return yield* Effect.tryPromise({
    try: () =>
      mkdir(dirname(destination), { recursive: true }).then(() =>
        writeFile(destination, json),
      ),
    catch: (cause) => StaticDocsError.make({ cause }),
  });
});

const snapshotDocsMetadata = Effect.fn("snapshotDocsMetadata")(function* (
  builder: ViteBuilder,
) {
  const output = builder.environments["client"]?.config.build.outDir;
  if (!output) return yield* fail("Client build output is unavailable");
  return yield* Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () =>
        preview({
          ...(builder.config.configFile === undefined
            ? {}
            : { configFile: builder.config.configFile }),
          preview: { port: 0, open: false },
        }),
      catch: (cause) => StaticDocsError.make({ cause }),
    }),
    (server) =>
      Effect.gen(function* () {
        const origin = server.resolvedUrls?.local[0];
        if (!origin) return yield* fail("Metadata preview URL is unavailable");
        const files = yield* listFiles(output);
        // Fallback URLs are excluded from SEO, but client navigation still
        // needs a static metadata response for every supported locale.
        const paths = new Set(
          files
            .map((file) => relative(output, file).replaceAll("\\", "/"))
            .filter((file) => file.endsWith(".html"))
            .map((file) => splitLocalePath(`/${file.slice(0, -5)}`).path)
            .filter((path) => path === "/docs" || path.startsWith("/docs/")),
        );
        const pages = [...paths]
          .flatMap((path) =>
            locales.map(
              (locale) => `${localizePath(path, locale).slice(1)}.html`,
            ),
          )
          .toSorted();
        if (pages.length === 0)
          return yield* fail("No prerendered documentation pages found");
        yield* Effect.forEach(
          pages,
          (page) => writeSnapshot(origin, output, page),
          { concurrency: 4 },
        );
        return yield* Effect.sync(() => {
          printLine(`[static-docs] Wrote ${pages.length} metadata snapshots`);
        });
      }),
    (server) => Effect.promise(() => server.close()),
  );
});

// Cloudflare prerenders in an isolated Worker, where TanStack's middleware cannot
// write to the host filesystem. Snapshot its public RPC through a local preview
// after prerendering, using the same Seroval JSON format as TanStack's static middleware.
export function staticDocsMetadata(): Plugin {
  return {
    name: "static-docs-metadata",
    enforce: "post",
    apply: "build",
    buildApp: {
      order: "post",
      handler: (builder) =>
        Effect.runPromise(
          snapshotDocsMetadata(builder).pipe(
            Effect.provide(FetchHttpClient.layer),
          ),
        ),
    },
  };
}
