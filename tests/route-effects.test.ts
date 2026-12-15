import assert from "node:assert/strict";
import test from "node:test";
import {
  isNotFound,
  isRedirect,
  notFound,
  redirect,
} from "@tanstack/react-router";
import { Effect, Exit } from "effect";
import { cacheSuccess } from "../src/lib/effect-cache";
import { routeRequest, runWebsiteEffect } from "../src/lib/effect-runtime";
import { effectTest } from "./effect-test";

effectTest("a cached load keeps its value and retries after a failure", () =>
  Effect.gen(function* () {
    let attempts = 0;
    const load = cacheSuccess(
      Effect.suspend(() => {
        attempts++;
        return attempts === 1
          ? Effect.fail("offline")
          : Effect.succeed(attempts);
      }),
    );

    const first = yield* Effect.exit(load);
    assert.ok(Exit.isFailure(first));
    const second = yield* load;
    assert.equal(second, 2);
    const cached = yield* load;
    assert.equal(cached, 2);
    assert.equal(attempts, 2);
  }),
);

await test("route redirects and not-found results reach the router unchanged", async () => {
  const signIn = redirect({ href: "/auth/sign-in" });
  await assert.rejects(runWebsiteEffect(Effect.fail(signIn)), (error) => {
    assert.ok(isRedirect(error));
    assert.equal(error, signIn);
    return true;
  });

  // A server function rejects with the router's own not-found value.
  await assert.rejects(
    runWebsiteEffect(
      routeRequest(() =>
        // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- server functions reject with the router's not-found object
        Promise.reject(notFound()),
      ),
    ),
    (error) => isNotFound(error),
  );
  await assert.rejects(
    runWebsiteEffect(
      routeRequest(() => Promise.reject(new Error("D1_ERROR: secret"))),
    ),
    { message: "Request failed" },
  );
});

await test("an abort interrupts the program and rejects with the signal's reason", async () => {
  const events: string[] = [];
  const controller = new AbortController();
  const reason = new Error("navigation left the page");
  const result = runWebsiteEffect(
    Effect.sync(() => {
      events.push("started");
    }).pipe(
      Effect.andThen(Effect.never),
      Effect.ensuring(
        Effect.sync(() => {
          events.push("finalized");
        }),
      ),
    ),
    controller.signal,
  );
  controller.abort(reason);
  await assert.rejects(result, (error) => error === reason);
  assert.deepEqual(events, ["started", "finalized"]);
});
