import { diagnosticSampling } from "./diagnostic-sampling";
import {
  runWebsiteEffect,
  routeRequest,
  RouteLoadError,
} from "@/lib/effect-runtime";
import { Effect, Option, Schema, Result, Random } from "effect";
import type { PostHog, Properties } from "posthog-js";
import type {
  AnalyticsEventCatalog,
  AnalyticsEventName,
} from "@/lib/analytics-events";
import {
  filterExceptionNoise,
  isMachineTranslated,
} from "@/lib/integrations/exception-noise";
import { redactSecretUrls } from "@/lib/integrations/url-redaction";
import { attributeWebVitals } from "@/lib/web-vitals-attribution";

// Preview builds can contain the production key. Only the public site may use it.
const POSTHOG_HOST = import.meta.env.VITE_POSTHOG_HOST;
const POSTHOG_KEY =
  typeof window === "undefined" ||
  globalThis.location.origin === "https://soulfiremc.com"
    ? import.meta.env.VITE_POSTHOG_KEY
    : undefined;
export const isPostHogConfigured = Boolean(POSTHOG_HOST && POSTHOG_KEY);

export type AnalyticsConsent = "granted" | "denied" | "pending";

// PostHog's own consent key, so choices made before lazy loading still apply.
const CONSENT_STORAGE_KEY = `__ph_opt_in_out_${POSTHOG_KEY}`;
const decodeConsent = Schema.decodeOption(
  Schema.fromJsonString(Schema.Unknown),
);

/** Reads the stored consent choice without loading posthog-js. */
export function readAnalyticsConsent(): AnalyticsConsent {
  if (!isPostHogConfigured || typeof window === "undefined") return "pending";
  return Result.try((): AnalyticsConsent => {
    const raw = globalThis.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (raw === null) return "pending";
    const stored = decodeConsent(raw);
    // Unreadable values behave like a first visit.
    if (Option.isNone(stored)) return "pending";
    const value = String(stored.value).toLowerCase();
    if (["1", "true", "yes"].includes(value)) return "granted";
    if (["0", "false", "no"].includes(value)) return "denied";
    return "pending";
  }).pipe(Result.getOrElse((): AnalyticsConsent => "pending"));
}

let client: Promise<PostHog | null> | null = null;

/**
 * Loads and initializes posthog-js once. It is kept out of the entry chunk and
 * loads only after the visitor has answered the consent banner.
 */
function loadPostHog(): Promise<PostHog | null> {
  if (!POSTHOG_HOST || !POSTHOG_KEY || typeof window === "undefined") {
    return Promise.resolve(null);
  }

  client ??= runWebsiteEffect(
    routeRequest(() => import("posthog-js")).pipe(
      Effect.bindTo("sdk"),
      Effect.bind("draw", () => Random.next),
      Effect.flatMap(({ sdk: { default: posthog }, draw }) =>
        Effect.try({
          try: () => {
            posthog.init(POSTHOG_KEY, {
              before_send: [
                filterExceptionNoise,
                attributeWebVitals,
                redactSecretUrls,
              ],
              api_host: POSTHOG_HOST,
              ui_host: "https://eu.posthog.com",
              defaults: "2025-05-24",
              ...diagnosticSampling(draw),
              capture_exceptions: true,
              debug: import.meta.env.DEV,
              cookieless_mode: "on_reject",
              loaded: (instance) => {
                instance.register({
                  app_version: import.meta.env.VITE_APP_VERSION,
                });
              },
            });
            // With pending consent, cookieless_mode "on_reject" drops every capture,
            // so queued errors wait until the visitor answers the banner.
            if (posthog.is_capturing()) flushEarlyExceptions(posthog);
            return posthog;
          },
          catch: (cause) => RouteLoadError.make({ cause }),
        }),
      ),
      Effect.orElseSucceed(() => {
        // A failed chunk load may be temporary, so a later call can retry.
        client = null;
        return null;
      }),
    ),
  );
  return client;
}

/** Stores the visitor's banner choice and sends errors queued before it. */
export function applyAnalyticsConsent(status: "granted" | "denied") {
  return Effect.promise(loadPostHog).pipe(
    Effect.map((posthog) => {
      if (!posthog) return null;
      if (status === "granted") posthog.opt_in_capturing();
      else posthog.opt_out_capturing();
      flushEarlyExceptions(posthog);
      return posthog;
    }),
  );
}

/**
 * Captures a catalog event once consent is known. Pending consent drops it.
 * The catalog keeps event names and property shapes consistent.
 */
export function captureAnalyticsEvent<Event extends AnalyticsEventName>(
  event: Event,
  properties: AnalyticsEventCatalog[Event],
) {
  if (readAnalyticsConsent() === "pending") return;
  void runWebsiteEffect(
    Effect.promise(loadPostHog).pipe(
      Effect.map((posthog) => posthog?.capture(event, properties)),
    ),
  );
}

type PendingException = { error: unknown; properties: Properties };
const MAX_EARLY_EXCEPTIONS = 10;
let earlyExceptions: PendingException[] | null = null;

function rememberException(error: unknown, properties: Properties) {
  if (earlyExceptions && earlyExceptions.length < MAX_EARLY_EXCEPTIONS) {
    earlyExceptions.push({ error, properties });
  }
}

function onEarlyError(event: ErrorEvent) {
  // Errors without an Error object are opaque cross-origin "Script error."
  // reports, which the noise filter would drop anyway.
  if (event.error) rememberException(event.error, translationContext());
}

function onEarlyRejection(event: PromiseRejectionEvent) {
  rememberException(event.reason, translationContext());
}

function translationContext(): Properties {
  return { document_translated: isMachineTranslated(document) };
}

function flushEarlyExceptions(posthog: PostHog) {
  globalThis.removeEventListener("error", onEarlyError);
  globalThis.removeEventListener("unhandledrejection", onEarlyRejection);
  const pending = earlyExceptions ?? [];
  earlyExceptions = null;
  for (const { error, properties } of pending) {
    posthog.captureException(error, properties);
  }
}

/**
 * Reports an error that the app caught itself, such as a recoverable React
 * error. Before posthog-js loads, the error waits in a short queue.
 */
export function captureAnalyticsException(
  error: unknown,
  properties: Properties = {},
) {
  if (!isPostHogConfigured || typeof window === "undefined") return;
  const withContext = { ...properties, ...translationContext() };
  if (earlyExceptions) {
    rememberException(error, withContext);
    if (readAnalyticsConsent() === "pending") return;
    void loadPostHog();
    return;
  }
  void runWebsiteEffect(
    Effect.promise(loadPostHog).pipe(
      Effect.map((posthog) => posthog?.captureException(error, withContext)),
    ),
  );
}

/** Waits until the page has loaded and the browser is idle. */
const pageIdle: Effect.Effect<void> = Effect.callback((resume) => {
  let idle: number | undefined;
  const schedule = () => {
    if ("requestIdleCallback" in globalThis) {
      idle = globalThis.requestIdleCallback(
        () => {
          resume(Effect.void);
        },
        { timeout: 3000 },
      );
    } else {
      resume(Effect.sleep("1 second"));
    }
  };
  if (document.readyState === "complete") schedule();
  else window.addEventListener("load", schedule, { once: true });
  return Effect.sync(() => {
    window.removeEventListener("load", schedule);
    if (idle !== undefined) globalThis.cancelIdleCallback(idle);
  });
});

/**
 * Loads posthog-js for returning visitors, who already chose, after the page
 * settles so analytics does not compete with hydration. First visits wait for
 * the banner. The browser entry point runs this once.
 */
export const preloadPostHog = Effect.gen(function* () {
  if (!isPostHogConfigured || typeof window === "undefined") return;
  if (readAnalyticsConsent() === "pending") return;
  yield* pageIdle;
  // loadPostHog resolves with null when the chunk fails to load.
  yield* Effect.promise(loadPostHog);
});

if (isPostHogConfigured && typeof window !== "undefined") {
  // PostHog's exception autocapture starts only after the lazy load, so keep
  // the first few uncaught errors until then.
  earlyExceptions = [];
  globalThis.addEventListener("error", onEarlyError);
  globalThis.addEventListener("unhandledrejection", onEarlyRejection);
}
