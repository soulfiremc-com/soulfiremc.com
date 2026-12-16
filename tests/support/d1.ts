import { pipe, Effect, FileSystem, Path, Record as EffectRecord } from "effect";
import { Miniflare } from "miniflare";
import { runWithD1Database } from "@/lib/db";
import type { RequestSessions } from "@/lib/db/replication";
import { defined } from "./defined";
import { runInTest } from "./run-in-test";

/**
 * Starts a local D1 database for each binding, applies the Drizzle
 * migrations, and gives a lookup of the bindings by name. The databases are disposed when
 * the scope closes. Provide `NodeServices.layer`.
 */
export const localD1 = <Binding extends string>(
  worker: string,
  databases: Readonly<Record<Binding, string>>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const runtime = yield* Effect.acquireRelease(
      Effect.sync(
        () =>
          new Miniflare({
            workers: [
              {
                config: {
                  name: worker,
                  compatibilityDate: "2026-04-13",
                  manifest: {
                    mainModule: "worker.js",
                    modules: {
                      "worker.js": {
                        type: "esm",
                        contents:
                          "export default { fetch() { return new Response(); } }",
                      },
                    },
                  },
                  env: pipe(
                    databases,
                    EffectRecord.map((id) => ({
                      type: "d1" as const,
                      id,
                    })),
                  ),
                },
              },
            ],
          }),
      ),
      (miniflare) => Effect.promise(() => miniflare.dispose()),
    );
    const directory = yield* path.fromFileUrl(
      new URL("../../drizzle-d1/", import.meta.url),
    );
    const files = yield* fs.readDirectory(directory);
    const migrations = yield* Effect.forEach(
      files.filter((file) => file.endsWith(".sql")).toSorted(),
      (file) =>
        fs.readFileString(path.join(directory, file)).pipe(
          Effect.map((sql) =>
            sql
              .split("--> statement-breakpoint")
              .map((statement) => statement.trim())
              .filter(Boolean),
          ),
        ),
      { concurrency: "unbounded" },
    );
    const migrated = yield* Effect.forEach(
      EffectRecord.keys(databases),
      (binding) =>
        Effect.gen(function* () {
          const database = yield* Effect.promise(() =>
            runtime.getD1Database(binding),
          );
          for (const statements of migrations)
            yield* Effect.promise(() =>
              database.batch(
                statements.map((statement) => database.prepare(statement)),
              ),
            );
          return [binding, database] as const;
        }),
      { concurrency: 1 },
    );
    const byBinding = new Map(migrated);
    return (binding: Binding) => defined(byBinding.get(binding));
  });

/**
 * Runs an Effect inside a request's D1 sessions, the way the Worker runs each
 * request. The sessions follow the Promise that starts inside them.
 */
export const inD1Request = <A, E, R>(
  sessions: RequestSessions,
  effect: Effect.Effect<A, E, R>,
) =>
  runInTest<R>().pipe(
    Effect.flatMap((runPromise) =>
      Effect.promise(() =>
        runWithD1Database(sessions, () => runPromise(effect)),
      ),
    ),
  );
