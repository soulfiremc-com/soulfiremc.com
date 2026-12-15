import assert from "node:assert/strict";
import { mock } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRouter,
} from "@tanstack/react-router";
import {
  createRequestHandler,
  getSsrStatus,
} from "@tanstack/react-router/ssr/server";
import { Effect } from "effect";
import type { RouterAppContext } from "@/routes/__root";
import { effectTest } from "./effect-test";

const loadSession = mock(() => Effect.succeed(null));
await mock.module("@/lib/route-session", () => ({
  requireRouteSession: loadSession,
  loadRouteSession: loadSession,
}));
await mock.module("@/components/site-shell", () => ({ SiteShell: () => null }));

const { Route: auth } = await import("@/routes/auth/$path");
const { Route: account } = await import("@/routes/account/$path");

const { Route: admin } = await import("@/routes/admin/$path");

// Mount the file routes without the app shell and the signed-in admin layout.
const root = createRootRouteWithContext<RouterAppContext>()({});
for (const [route, path] of [
  [auth, "/auth/$path"],
  [account, "/account/$path"],
  [admin, "/admin/$path"],
] as const) {
  Object.assign(route.options, { getParentRoute: () => root, path });
}
const routeTree = root.addChildren([auth, account, admin]);

function navigate(path: string) {
  const handler = createRequestHandler({
    request: new Request(new URL(path, "http://localhost")),
    createRouter: () =>
      createRouter({
        routeTree,
        context: { queryClient: new QueryClient() },
        isServer: true,
      }),
  });
  return Effect.promise(() =>
    handler(
      ({ router }) => new Response(null, { status: getSsrStatus(router) }),
    ),
  );
}

effectTest(
  "unknown pages keep their HTTP status and redirect target before reading the session",
  () =>
    Effect.gen(function* () {
      assert.equal((yield* navigate("/account/unknown")).status, 404);
      assert.equal((yield* navigate("/admin/unknown")).status, 404);
      const login = yield* navigate("/auth/login?redirectTo=%2Fdownload");
      assert.equal(login.status, 307);
      assert.equal(
        login.headers.get("Location"),
        "/auth/sign-in?redirectTo=%2Fdownload",
      );
      assert.equal(loadSession.mock.calls.length, 0);
    }),
);
