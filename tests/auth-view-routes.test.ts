import assert from "node:assert/strict";
import { mock } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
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

const { Route: authIndex } = await import("@/routes/auth/index");
const { Route: accountIndex } = await import("@/routes/account/index");
const { Route: adminIndex } = await import("@/routes/admin/index");
const { Route: resources } = await import("@/routes/resources/index");
const { Route: resource } = await import("@/routes/resources/$");
const { Route: demo } = await import("@/routes/demo-video");
const { Route: donate } = await import("@/routes/{-$lang}/donate");
const { Route: lang } = await import("@/routes/{-$lang}/route");
const { Route: discord } = await import("@/routes/discord");
const { Route: github } = await import("@/routes/github");

// Mount the file routes without the app shell and the signed-in admin layout.
const root = createRootRouteWithContext<RouterAppContext>()({});
const routes = [
  [auth, "/auth/$path"],
  [account, "/account/$path"],
  [admin, "/admin/$path"],
  [authIndex, "/auth"],
  [accountIndex, "/account"],
  [adminIndex, "/admin"],
  [resources, "/resources/"],
  [resource, "/resources/$"],
  [demo, "/demo-video"],
  [donate, "/{-$lang}/donate"],
  [lang, "/{-$lang}"],
  [discord, "/discord"],
  [github, "/github"],
] as const;
for (const [route, path] of routes) {
  Object.assign(route.options, { getParentRoute: () => root, path });
}
const routeTree = root.addChildren(routes.map(([route]) => route));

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
      loadSession.mockClear();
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

effectTest(
  "server redirects preserve destinations, search and status codes",
  () =>
    Effect.gen(function* () {
      for (const [path, status, target] of [
        [
          "/auth?redirectTo=%2Fdownload",
          307,
          "/auth/sign-in?redirectTo=%2Fdownload",
        ],
        ["/admin", 307, "/admin/users"],
        ["/account", 307, "/account/settings"],
        ["/resources", 301, "/docs/concepts/plugins"],
        ["/resources/old", 301, "/docs/concepts/plugins"],
        ["/demo-video", 307, "https://www.youtube.com/watch?v=BD-xE8vbHtQ"],
        ["/discord", 307, import.meta.env.VITE_DISCORD_LINK],
        ["/github", 307, import.meta.env.VITE_GITHUB_LINK],
        ["/de/donate", 307, "/de/pricing"],
        ["/en", 308, "/"],
      ] as const) {
        const response = yield* navigate(path);
        assert.equal(response.status, status, path);
        assert.equal(response.headers.get("Location"), target, path);
      }
      assert.equal((yield* navigate("/xx")).status, 404);
    }),
);

effectTest("client navigation follows the account index redirect", () =>
  Effect.gen(function* () {
    const router = createRouter({
      routeTree,
      context: { queryClient: new QueryClient() },
      history: createMemoryHistory({ initialEntries: ["/"] }),
      isServer: false,
      origin: "http://localhost",
    });
    yield* Effect.promise(() => router.navigate({ to: "/account" }));
    assert.equal(router.state.location.pathname, "/account/settings");
  }),
);
