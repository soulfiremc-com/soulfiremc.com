import { strict as assert } from "node:assert";
import { test } from "node:test";
import { type AuthClient, sessionOptions } from "@better-auth-ui/core";
import { Effect } from "effect";
import { sessionQueryOptions } from "../src/lib/auth/session-query";
import { effectTest } from "./effect-test";

type GetSessionInput = { fetchOptions?: { signal?: AbortSignal } };

function fakeClient(calls: GetSessionInput[]) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the query only calls getSession
  return {
    getSession: (input: GetSessionInput) => {
      calls.push(input);
      return Promise.resolve({ user: { id: "user-1" } });
    },
  } as unknown as AuthClient;
}

void test("the header session query shares Better Auth UI's cache entry", () => {
  const client = fakeClient([]);
  assert.deepEqual(
    sessionQueryOptions(client).queryKey,
    sessionOptions(client).queryKey,
  );
});

effectTest(
  "the header session query throws on errors and can be cancelled",
  () =>
    Effect.gen(function* () {
      const calls: GetSessionInput[] = [];
      const signal = yield* Effect.abortSignal;
      const { queryFn } = sessionQueryOptions(fakeClient(calls));
      assert.ok(typeof queryFn === "function");
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the query function reads only the signal
      const context = { signal } as Parameters<typeof queryFn>[0];
      const result = yield* Effect.promise(() =>
        Promise.resolve(queryFn(context)),
      );
      assert.deepEqual(result, { user: { id: "user-1" } });
      assert.deepEqual(calls, [{ fetchOptions: { signal, throw: true } }]);
    }),
);
