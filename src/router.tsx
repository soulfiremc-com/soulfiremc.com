import { Effect } from "effect";
import { runWebsiteEffect, routeRequest } from "@/lib/effect-runtime";
import { environmentManager, QueryClient } from "@tanstack/react-query";
import { createRouter, deepEqual } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { preloadAuthUi } from "@/lib/auth/lazy-auth-ui";
import { isAuthUiPath } from "@/lib/auth-ui-config";
import { preloadDocsContentForHydration } from "@/lib/docs/hydration";
import { splitLocalePath } from "@/lib/i18n";
import { loadMessages } from "@/lib/messages";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // A failed server render should fail fast instead of stalling the
        // document through retry backoff.
        retry: environmentManager.isServer() ? 0 : 3,
        structuralSharing: (previous, next) =>
          deepEqual(previous, next) ? previous : next,
      },
    },
  });

  const router = createRouter({
    routeTree,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
    scrollRestorationBehavior: "auto",
    defaultStructuralSharing: true,
    context: {
      queryClient,
    },
    hydrate: (): Promise<void> =>
      runWebsiteEffect(
        Effect.all(
          [
            preloadDocsContentForHydration(),
            isAuthUiPath(globalThis.location.pathname)
              ? preloadAuthUi.pipe(
                  Effect.catch(() => Effect.logDebug("Route preload failed")),
                )
              : Effect.void,
            // Server-rendered text must match the first client render.
            routeRequest(() =>
              Promise.resolve(
                loadMessages(
                  splitLocalePath(globalThis.location.pathname).locale,
                ),
              ),
            ),
          ],
          { concurrency: "unbounded", discard: true },
        ),
      ),
  });

  // Auth forms and settings cards load on demand. Start that load with the
  // route chunks so the page does not render empty cards first.
  router.subscribe("onBeforeLoad", ({ toLocation }) => {
    if (isAuthUiPath(toLocation.pathname))
      void runWebsiteEffect(
        preloadAuthUi.pipe(
          Effect.catch(() => Effect.logDebug("Route preload failed")),
        ),
      );
  });

  setupRouterSsrQueryIntegration({
    queryClient,
    router,
  });

  return router;
}
