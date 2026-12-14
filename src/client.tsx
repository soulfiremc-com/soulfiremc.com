import { StartClient } from "@tanstack/react-start/client";
import { DateTime } from "effect";
import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import {
  captureAnalyticsException,
  isPostHogConfigured,
} from "@/lib/integrations/posthog";
import { installOutboundClickTracking } from "@/lib/outbound-click-tracking";
import { createRecoverableErrorHandler } from "@/lib/react-error-reporting";

installOutboundClickTracking();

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
