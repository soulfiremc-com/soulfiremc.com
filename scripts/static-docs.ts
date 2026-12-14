import { locales, localizePath, splitLocalePath } from "../src/lib/i18n.ts";
import { Console, Effect, FileSystem, Layer, Path, Schema } from "effect";
import { Digest } from "effect/crypto";
import { FetchHttpClient, HttpClient } from "effect/http";
import { fromCrossJSON, type SerovalNode, toJSONAsync } from "seroval";
import { type Plugin, preview, type ViteBuilder } from "vite";
import { listFiles } from "./lib/files.ts";
import { scriptLayer } from "./lib/run-main.ts";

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
  const digest = yield* Digest.Digest;
  const key = yield* digest.digestHex(
    Digest.sha1,
    new TextEncoder().encode(`${docsMetadataFunctionId}__${hash}`),
  );
  const fs = yield* FileSystem.FileSystem;
  const pathService = yield* Path.Path;
  const destination = pathService.join(
    output,
    "__tsr/staticServerFnCache",
    `${key}.json`,
  );
  const serialized = yield* toSerovalJson(response);
  const json = yield* encodeJson(serialized);
  yield* fs.makeDirectory(pathService.dirname(destination), {
    recursive: true,
  });
  return yield* fs.writeFileString(destination, json);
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
        const pathService = yield* Path.Path;
        const files = yield* listFiles(output);
        // Fallback URLs are excluded from SEO, but client navigation still
        // needs a static metadata response for every supported locale.
        const paths = new Set(
          files
            .map((file) =>
              pathService.relative(output, file).replaceAll("\\", "/"),
            )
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
        return yield* Console.log(
          `[static-docs] Wrote ${pages.length} metadata snapshots`,
        );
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
        // oxlint-disable-next-line eslint/no-restricted-properties -- Vite's buildApp hook must return a Promise, so the docs snapshot runs as its own program here.
        Effect.runPromise(
          snapshotDocsMetadata(builder).pipe(
            Effect.provide(Layer.merge(FetchHttpClient.layer, scriptLayer)),
          ),
        ),
    },
  };
}
