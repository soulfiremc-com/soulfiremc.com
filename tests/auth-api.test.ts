import assert from "node:assert/strict";
import { APIError } from "better-auth/api";
import { Effect, Schema } from "effect";
import { failTestPromise, effectTest } from "./effect-test";
import { assertFails } from "./support/effect";
import { AuthApiError, makeAuthApi } from "@/lib/auth-api";

effectTest("getSession passes the headers and cookie cache option", () =>
  Effect.gen(function* () {
    const headers = new Headers({ cookie: "session=1" });
    const calls: unknown[] = [];
    const api = makeAuthApi({
      getSession: (input) => {
        calls.push(input);
        return Promise.resolve(null);
      },
    });
    const session = yield* api.getSession({
      headers,
      disableCookieCache: true,
    });
    assert.equal(session, null);
    assert.deepEqual(calls, [{ headers, query: { disableCookieCache: true } }]);
  }),
);

effectTest("a Better Auth APIError keeps its status and message", () =>
  assertFails(
    makeAuthApi({
      getSession: () =>
        failTestPromise(
          new APIError("UNAUTHORIZED", { message: "No session" }),
        ),
    }).getSession({ headers: new Headers(), disableCookieCache: false }),
    (error: unknown) => {
      assert.ok(Schema.is(AuthApiError)(error));
      assert.equal(error.operation, "getSession");
      assert.equal(error.status, 401);
      assert.equal(error.detail, "No session");
      return true;
    },
  ),
);

effectTest("other failures map to status 500", () =>
  assertFails(
    makeAuthApi({
      getSession: () => failTestPromise(new Error("D1 offline")),
    }).getSession({ headers: new Headers(), disableCookieCache: false }),
    (error: unknown) => {
      assert.ok(Schema.is(AuthApiError)(error));
      assert.equal(error.status, 500);
      assert.equal(error.detail, "D1 offline");
      return true;
    },
  ),
);
