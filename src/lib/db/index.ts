import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import { Effect } from "effect";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import * as generatedAuthSchema from "./auth-schema";
import type { RequestSessions } from "./replication";
import * as schema from "./schema";

export const dbSchema = { ...generatedAuthSchema, ...schema };

const databaseStorage = new AsyncLocalStorage<RequestSessions>();

export function runWithD1Database<T>(
  sessions: RequestSessions,
  callback: () => T,
): T {
  return databaseStorage.run(sessions, callback);
}

const missingRequestError = () =>
  new Error("Database access requires a Worker request context.");

/** Guard service callbacks before they can do any work outside a request. */
export const requireD1Request = Effect.suspend(() =>
  databaseStorage.getStore() ? Effect.void : Effect.fail(missingRequestError()),
);

// D1's prepare and bind are synchronous. If no request owns the statement,
// every execution must fail, even after another request starts.
const missingRequest = () =>
  runWebsiteEffect(Effect.fail(missingRequestError()));
const unboundStatement: Pick<D1PreparedStatement, keyof D1PreparedStatement> = {
  bind: () => unboundStatement,
  first: missingRequest,
  run: missingRequest,
  all: missingRequest,
  raw: missingRequest,
};
type SessionClient = Pick<D1Database, "prepare" | "batch">;

function createDatabase(
  target: keyof RequestSessions,
): DrizzleD1Database<typeof dbSchema> & { readonly $client: SessionClient } {
  // Better Auth and its CLI need the schema before a Worker request exists.
  const client: SessionClient = {
    prepare(sql) {
      const session = databaseStorage.getStore()?.[target];
      return session ? session.prepare(sql) : unboundStatement;
    },
    batch(statements) {
      const session = databaseStorage.getStore()?.[target];
      if (!session || statements.includes(unboundStatement))
        return missingRequest();
      return session.batch(statements);
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Drizzle D1 requires the full binding but uses only prepare and batch. Expose only these methods on $client.
  return drizzle(client as D1Database, { schema: dbSchema });
}

export const db = createDatabase("primary");
export const reviewDb = createDatabase("reviews");
