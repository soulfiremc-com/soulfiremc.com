import { Effect } from "effect";
import type { HttpClient } from "effect/http";
import { Database, database } from "@/lib/database";
import { runWebsiteEffect } from "@/lib/effect-runtime";

/** The services that server functions and server routes can use. */
export type ServerServices = HttpClient.HttpClient | Database;

/**
 * Runs a server-side program with the request's database. Failures become the
 * same public errors as `runWebsiteEffect`.
 */
export function runServerEffect<A, E>(
  program: Effect.Effect<A, E, ServerServices>,
  signal?: AbortSignal,
) {
  return runWebsiteEffect(
    program.pipe(Effect.provideService(Database, database)),
    signal,
  );
}
