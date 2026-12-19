import { FetchHttpClient, HttpClient } from "effect/http";
import assert from "node:assert/strict";
import {
  isNotFound,
  isRedirect,
  notFound,
  redirect,
} from "@tanstack/react-router";
import { Effect, Exit } from "effect";
import { cacheSuccess } from "../src/lib/effect-cache";
import { routeRequest, runWebsiteEffect } from "../src/lib/effect-runtime";
import { failTestPromise, effectTest } from "./effect-test";
import { assertFails, rejection } from "./support/effect";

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

effectTest(
  "route redirects and not-found results reach the router unchanged",
  () =>
    Effect.gen(function* () {
      const signIn = redirect({ href: "/auth/sign-in" });
      yield* assertFails(
        Effect.promise(() => runWebsiteEffect(Effect.fail(signIn))),
        (error) => {
          assert.ok(isRedirect(error));
          assert.equal(error, signIn);
          return true;
        },
      );

      // A server function rejects with the router's own not-found value.
      yield* assertFails(
        Effect.promise(() =>
          runWebsiteEffect(routeRequest(() => failTestPromise(notFound()))),
        ),
        (error) => isNotFound(error),
      );
      yield* assertFails(
        Effect.promise(() =>
          runWebsiteEffect(
            routeRequest(() => failTestPromise(new Error("D1_ERROR: secret"))),
          ),
        ),
        { message: "Request failed" },
      );
    }),
);

effectTest(
  "an abort interrupts the program and rejects with the signal's reason",
  () => {
    // The router owns this controller and aborts when navigation leaves the page.
    const controller = new AbortController();
    return Effect.gen(function* () {
      const events: string[] = [];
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
      const error = yield* rejection(() => result);
      assert.equal(error, reason);
      assert.deepEqual(events, ["started", "finalized"]);
    });
  },
);

effectTest("an abort preserves a router-owned cancellation value", () => {
  const controller = new AbortController();
  return Effect.gen(function* () {
    const reason = { route: "/docs", cancelled: true };
    const pending = runWebsiteEffect(Effect.never, controller.signal);
    controller.abort(reason);
    const error = yield* rejection(() => pending);
    assert.equal(error, reason);
  });
});

const readWithFetch = (body: string) =>
  Effect.promise(() =>
    runWebsiteEffect(
      HttpClient.get("https://example.com").pipe(
        Effect.flatMap((response) => response.text),
        Effect.provideService(FetchHttpClient.Fetch, () =>
          Promise.resolve(new Response(body)),
        ),
      ),
    ),
  );

effectTest("concurrent website requests keep their own fetch overrides", () =>
  Effect.gen(function* () {
    const results = yield* Effect.all(
      [readWithFetch("first"), readWithFetch("second")],
      {
        concurrency: "unbounded",
      },
    );
    assert.deepEqual(results, ["first", "second"]);
  }),
);
