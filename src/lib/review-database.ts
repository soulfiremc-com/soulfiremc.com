import { type Context, Effect } from "effect";
import { Database, type DatabaseError } from "@/lib/database";
import { ReviewStoreError } from "@/lib/review-workflows";

/**
 * Runs review queries on the given database. Review workflows match on
 * `ReviewStoreError`, so database failures keep that tag and operation.
 */
export function provideReviewDatabase(
  service: Context.Service.Shape<typeof Database>,
) {
  return <A>(program: Effect.Effect<A, DatabaseError, Database>) =>
    program.pipe(
      Effect.provideService(Database, service),
      Effect.mapError(({ operation, cause }) =>
        ReviewStoreError.make({ operation, cause }),
      ),
    );
}
