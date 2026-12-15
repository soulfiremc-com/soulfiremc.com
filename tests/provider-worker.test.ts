import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  Effect,
  FileSystem,
  Path,
  Record as EffectRecord,
  Schema,
} from "effect";
import assert from "node:assert/strict";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { locales, localizePath } from "@/lib/i18n";
import { translate } from "@/lib/messages";
import en from "@/lib/messages/en.json";
import { readTestBody, effectTest } from "./effect-test";
import { defined } from "./support/defined";
import { optionalEnv } from "./support/env";
import { decodeJsonEffect } from "./support/json";

const workerBundle = optionalEnv("PROVIDER_WORKER_BUNDLE");

const decodeWorkerConfig = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      compatibilityDate: Schema.String,
      compatibilityFlags: Schema.Array(Schema.String),
      env: Schema.Record(
        Schema.String,
        Schema.Struct({
          type: Schema.String,
          value: Schema.optional(Schema.String),
        }),
      ),
    }),
  ),
);

/** Collects every string inside a JSON value. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap((item) => strings(item));
  if (!value || typeof value !== "object") return [];
  return EffectRecord.values(value).flatMap((item) => strings(item));
}

/** Requests a page from the Worker and reads its HTML. */
const dispatch = (mf: Miniflare, path: string) =>
  Effect.promise(() => mf.dispatchFetch(`https://soulfiremc.com${path}`)).pipe(
    Effect.flatMap((response) =>
      readTestBody(() => response.text()).pipe(
        Effect.map((html) => ({ status: response.status, html })),
      ),
    ),
  );

/** Starts the built Worker in Miniflare and disposes it when the scope closes. */
const startWorker = (bundleDirectory: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const bundle = path.resolve(bundleDirectory);
    const config = yield* fs
      .readFileString(path.join(bundle, "../worker.config.json"))
      .pipe(Effect.flatMap(decodeWorkerConfig));
    const files = yield* fs.readDirectory(bundle, { recursive: true });
    const modules = [
      { type: "ESModule" as const, path: path.join(bundle, "index.js") },
      ...files
        .filter((file) => file !== "index.js" && /\.(js|wasm)$/u.test(file))
        .map((file) => ({
          type: file.endsWith(".wasm")
            ? ("CompiledWasm" as const)
            : ("ESModule" as const),
          path: path.join(bundle, file),
        })),
    ];
    const mf = yield* Effect.acquireRelease(
      Effect.sync(
        () =>
          new Miniflare(
            convertV4MiniflareOptions({
              workers: [
                {
                  name: "provider-regression",
                  modules,
                  modulesRoot: bundle,
                  compatibilityDate: config.compatibilityDate,
                  compatibilityFlags: [...config.compatibilityFlags],
                  d1Databases: { DB: "provider-regression" },
                  bindings: EffectRecord.fromEntries(
                    EffectRecord.toEntries(config.env)
                      .filter(([, value]) => value.type === "text")
                      .map(([key, value]) => [key, value.value ?? ""]),
                  ),
                  outboundService: (request) => {
                    const url = new URL(request.url);
                    if (
                      url.hostname === "discord.com" &&
                      url.pathname.includes("/invites/")
                    )
                      return Response.json({
                        code: "regression",
                        guild: {
                          id: "1",
                          name: "Test guild",
                          icon: null,
                          description: null,
                        },
                        approximate_member_count: 12_345,
                        approximate_presence_count: 123,
                      });
                    if (url.hostname === "localts.store")
                      return Response.json({
                        success: true,
                        products: [
                          { category: "Minecraft (Full Access)", stock: 12 },
                        ],
                      });
                    if (url.hostname === "ravealts.com")
                      return Response.json({
                        success: true,
                        data: [{ category: "Cookies", stockCount: 87 }],
                      });
                    if (url.hostname === "app.nicealts.com")
                      return Response.json({ stock: { "9": 5, "7": 0 } });
                    if (url.hostname === "zzxgp.me")
                      return Response.json([{ name: "mctoken NFA", stock: 3 }]);
                    return new Response(null, {
                      status: 302,
                      headers: { location: "https://discord.gg/regression" },
                    });
                  },
                },
              ],
            }),
          ),
      ),
      (worker) => Effect.promise(() => worker.dispose()),
    );
    yield* Effect.promise(() => mf.ready);
    return mf;
  });

// Run against the actual production Worker, without prerendered HTML or live
// provider services. Ordinary Node tests cannot enforce Worker I/O ownership.
(workerBundle ? effectTest : effectTest.skip)(
  "concurrent provider pages finish with cold Discord caches in the Workers runtime",
  () =>
    Effect.gen(function* () {
      const mf = yield* startWorker(defined(workerBundle));
      for (const phase of ["cold", "warm"])
        yield* Effect.forEach(
          [
            "/get-accounts",
            "/de/get-accounts",
            "/pl/get-accounts",
            "/ru/get-accounts",
          ],
          (path) =>
            dispatch(mf, path).pipe(
              Effect.tap(({ status, html }) =>
                Effect.sync(() => {
                  assert.equal(
                    status,
                    200,
                    `${phase}: ${path}: ${html.slice(0, 500)}`,
                  );
                  assert.ok(html.includes("Localts"), `${phase}: ${path}`);
                }),
              ),
            ),
          { concurrency: "unbounded" },
        );

      // Exercise SSR, not prerendered files, so dynamic catalog values and head
      // metadata must resolve correctly in the deployed runtime too.
      for (const locale of locales) {
        yield* Effect.forEach(
          [
            ["/", "home.meta.title"],
            ["/download", "download.title"],
            ["/pricing", "support.meta.title"],
            ["/get-accounts", "providers.accounts.meta.title"],
            ["/get-proxies", "providers.proxies.meta.title"],
            ["/get-accounts/localts", null],
            ["/get-proxies/webshare", null],
          ] as const,
          ([path, titleKey]) =>
            Effect.gen(function* () {
              const localizedPath = localizePath(path, locale);
              const { status, html } = yield* dispatch(mf, localizedPath);
              assert.equal(status, 200, localizedPath);
              if (titleKey) {
                const title = translate(locale, titleKey);
                assert.ok(
                  html.includes(
                    `<title>${title.replaceAll("&", "&amp;")}</title>`,
                  ),
                  `${localizedPath}: translated page title`,
                );
              }
              const document = html.replaceAll(
                /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/giu,
                "",
              );
              for (const key of EffectRecord.keys(en)) {
                assert.ok(
                  !document.includes(key),
                  `${localizedPath}: unresolved visible message ${key}`,
                );
              }
              for (const [, json] of html.matchAll(
                /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gu,
              )) {
                const structuredData = yield* decodeJsonEffect(defined(json));
                for (const value of strings(structuredData)) {
                  assert.ok(
                    !EffectRecord.keys(en).some((key) => value.includes(key)),
                    `${localizedPath}: unresolved structured message ${value}`,
                  );
                }
              }
            }),
          { concurrency: "unbounded" },
        );
      }
    }),
  { layer: NodeServices.layer, timeout: 60_000 },
);
