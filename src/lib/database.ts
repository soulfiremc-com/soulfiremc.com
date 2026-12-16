import { Context, Effect, Schema } from "effect";
import { db, requireD1Request, reviewDb } from "@/lib/db";

/** A Drizzle client bound to one of the request's D1 sessions. */
export type DrizzleDb = typeof db;

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class DatabaseError extends Schema.TaggedError<
  DatabaseError,
  { readonly brand: unique symbol }
>()("DatabaseError", {
  operation: Schema.String,
  cause: Schema.Unknown,
}) {}

type Query = <A>(
  operation: string,
  run: (db: DrizzleDb) => PromiseLike<A>,
) => Effect.Effect<A, DatabaseError>;

/**
 * Runs Drizzle statements on the Worker request's D1 sessions. `query` uses
 * the primary session. `queryReviews` uses the session whose bookmark the
 * response publishes, so review lists show the visitor's own writes.
 */
export class Database extends Context.Service<
  Database,
  { readonly query: Query; readonly queryReviews: Query }
>()("soulfiremc.com/lib/database") {}

function makeQuery(client: DrizzleDb): Query {
  return (operation, run) =>
    Effect.tryPromise({
      try: () => run(client),
      catch: (cause) => DatabaseError.make({ operation, cause }),
      // An executing D1 statement must finish before the response publishes
      // its bookmark.
    }).pipe(Effect.uninterruptible);
}

export function makeDatabase(clients: {
  readonly primary: DrizzleDb;
  readonly reviews: DrizzleDb;
}): Context.Service.Shape<typeof Database> {
  return {
    query: makeQuery(clients.primary),
    queryReviews: makeQuery(clients.reviews),
  };
}

/** Resolves the current Worker request's D1 sessions when each statement runs. */
export const database: Context.Service.Shape<typeof Database> = {
  query: requestQuery(db),
  queryReviews: requestQuery(reviewDb),
};

function requestQuery(client: DrizzleDb): Query {
  const execute = makeQuery(client);
  return (operation, run) =>
    requireD1Request.pipe(
      Effect.mapError((cause) => DatabaseError.make({ operation, cause })),
      Effect.flatMap(() => execute(operation, run)),
    );
}

/** Runs a statement on the primary session. */
export function query<A>(
  operation: string,
  run: (db: DrizzleDb) => PromiseLike<A>,
) {
  return Database.pipe(
    Effect.flatMap((service) => service.query(operation, run)),
  );
}

/** Runs a statement on the review session. */
export function queryReviews<A>(
  operation: string,
  run: (db: DrizzleDb) => PromiseLike<A>,
) {
  return Database.pipe(
    Effect.flatMap((service) => service.queryReviews(operation, run)),
  );
}
