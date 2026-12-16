import { strict as assert } from "node:assert";
import { test } from "node:test";
import { type AuthClient, sessionOptions } from "@better-auth-ui/core";
import { Effect } from "effect";
import { sessionQueryOptions } from "../src/lib/auth/session-query";
import { assertFails } from "./support/effect";
import { failTestPromise, effectTest } from "./effect-test";

type GetSessionInput = { fetchOptions?: { signal?: AbortSignal } };

function fakeClient(getSession: (input: GetSessionInput) => Promise<unknown>) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the query only calls getSession
  return { getSession } as unknown as AuthClient;
}

void test("the header session query shares Better Auth UI's cache entry", () => {
  const client = fakeClient(() => Promise.resolve(null));
  assert.deepEqual(
    sessionQueryOptions(client).queryKey,
    sessionOptions(client).queryKey,
  );
});

function fetchSession(client: AuthClient, signal: AbortSignal) {
  const { queryFn } = sessionQueryOptions(client);
  assert.ok(typeof queryFn === "function");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the query function reads only the signal
  const context = { signal } as Parameters<typeof queryFn>[0];
  return Effect.promise(() => Promise.resolve(queryFn(context)));
}

effectTest(
  "the header session query unwraps authenticated and signed-out responses",
  () =>
    Effect.gen(function* () {
      const signal = yield* Effect.abortSignal;
      for (const data of [{ user: { id: "user-1" } }, null]) {
        const client = fakeClient((input) => {
          assert.equal(input.fetchOptions?.signal, signal);
          return Promise.resolve({ data, error: null });
        });
        const session = yield* fetchSession(client, signal);
        assert.deepEqual(session, data);
      }
    }),
);

effectTest(
  "the header session query rejects API and transport failures with a generic message",
  () =>
    Effect.gen(function* () {
      const signal = yield* Effect.abortSignal;
      for (const client of [
        fakeClient(() =>
          Promise.resolve({
            data: null,
            error: { status: 500, message: "private" },
          }),
        ),
        fakeClient(() => failTestPromise(new Error("offline"))),
      ]) {
        yield* assertFails(fetchSession(client, signal), {
          message: "Request failed",
        });
      }
    }),
);

effectTest("an aborted session request preserves the caller's reason", () => {
  // TanStack owns the signal and cancels in-flight queries.
  const controller = new AbortController();
  return Effect.gen(function* () {
    const reason = new Error("session query cancelled");
    const client = fakeClient(() => {
      controller.abort(reason);
      return failTestPromise(reason);
    });
    yield* assertFails(
      fetchSession(client, controller.signal),
      (error) => error === reason,
    );
  });
});
