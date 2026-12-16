import assert from "node:assert/strict";
import { Effect, Schema } from "effect";
import { failTestPromise, effectTest } from "./effect-test";
import { assertFails } from "./support/effect";
import {
  Database,
  DatabaseError,
  database,
  makeDatabase,
  query,
  queryReviews,
} from "@/lib/database";
import { db, reviewDb } from "@/lib/db";
import { provideReviewDatabase } from "@/lib/review-database";
import { ReviewStoreError } from "@/lib/review-workflows";

const service = makeDatabase({ primary: db, reviews: reviewDb });
const provide = Effect.provideService(Database, service);

effectTest(
  "query runs on the primary client and queryReviews on the review client",
  () =>
    Effect.gen(function* () {
      const primary = yield* query("primary", (client) =>
        Promise.resolve(client === db),
      ).pipe(provide);
      const reviews = yield* queryReviews("reviews", (client) =>
        Promise.resolve(client === reviewDb),
      ).pipe(provide);
      assert.equal(primary, true);
      assert.equal(reviews, true);
    }),
);

effectTest(
  "a rejected statement fails with DatabaseError and its operation",
  () =>
    assertFails(
      query("Users.find", () => failTestPromise(new Error("D1_ERROR"))).pipe(
        provide,
      ),
      (error: unknown) => {
        assert.ok(Schema.is(DatabaseError)(error));
        assert.equal(error.operation, "Users.find");
        assert.deepEqual(error.cause, new Error("D1_ERROR"));
        return true;
      },
    ),
);

effectTest("review queries keep the ReviewStoreError tag and operation", () =>
  assertFails(
    queryReviews("moderate", () => failTestPromise(new Error("busy"))).pipe(
      provideReviewDatabase(service),
    ),
    (error: unknown) => {
      assert.ok(Schema.is(ReviewStoreError)(error));
      assert.equal(error.operation, "moderate");
      assert.deepEqual(error.cause, new Error("busy"));
      return true;
    },
  ),
);

effectTest(
  "request queries fail before calling a statement outside a Worker",
  () =>
    Effect.gen(function* () {
      let calls = 0;
      const statement = () => {
        calls++;
        return Promise.resolve(0);
      };
      for (const run of [database.query, database.queryReviews]) {
        const failure = yield* Effect.flip(run("Missing.request", statement));
        assert.ok(Schema.is(DatabaseError)(failure));
        assert.equal(failure.operation, "Missing.request");
        assert.ok(failure.cause instanceof Error);
        assert.equal(
          failure.cause.message,
          "Database access requires a Worker request context.",
        );
      }
      assert.equal(calls, 0);
    }),
);
