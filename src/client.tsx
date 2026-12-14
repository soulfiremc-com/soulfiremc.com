import { StartClient } from "@tanstack/react-start/client";
import { DateTime, Effect } from "effect";
import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import {
  captureAnalyticsException,
  isPostHogConfigured,
  preloadPostHog,
} from "@/lib/integrations/posthog";
import { installOutboundClickTracking } from "@/lib/outbound-click-tracking";
import { createRecoverableErrorHandler } from "@/lib/react-error-reporting";

installOutboundClickTracking();
// oxlint-disable-next-line eslint/no-restricted-properties -- The browser entry point starts the analytics preload as its own background program.
Effect.runFork(preloadPostHog);

globalThis.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();

  // Avoid reload loops for genuine network failures.
  const key = "vite-preload-reload";
  const lastReload = Number(sessionStorage.getItem(key) ?? 0);
  const now = DateTime.toEpochMillis(DateTime.nowUnsafe());

  if (now - lastReload > 10_000) {
    sessionStorage.setItem(key, String(now));
    globalThis.location.reload();
  }
});

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>,
    import.meta.env.DEV
      ? {}
      : {
          onRecoverableError: createRecoverableErrorHandler(
            isPostHogConfigured ? captureAnalyticsException : undefined,
          ),
        },
  );
});
