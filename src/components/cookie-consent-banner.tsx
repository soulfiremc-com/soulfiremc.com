"use client";

import { Link } from "@tanstack/react-router";
import { useAtomSet } from "@effect/atom-react";
import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import { useT } from "@/lib/i18n-react";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { websiteRuntime } from "@/lib/atom-runtime";
import {
  CONSENT_CHANGE_EVENT,
  REOPEN_EVENT,
  useAnalyticsConsent,
} from "@/lib/cookie-consent";
import { applyAnalyticsConsent } from "@/lib/integrations/posthog";

const consentAtom = websiteRuntime
  .fn((status: "granted" | "denied") =>
    applyAnalyticsConsent(status).pipe(
      Effect.andThen((posthog) =>
        Effect.sync(() => {
          if (posthog)
            globalThis.dispatchEvent(new Event(CONSENT_CHANGE_EVENT));
        }),
      ),
    ),
  )
  .pipe(Atom.keepAlive);
const closeBannerAtom = websiteRuntime
  .fn(
    ({
      close,
      restoreFocus,
    }: {
      close: () => void;
      restoreFocus: () => void;
    }) =>
      Effect.sleep("1 millis").pipe(
        Effect.andThen(
          Effect.sync(() => {
            close();
            restoreFocus();
          }),
        ),
      ),
  )
  .pipe(Atom.keepAlive);

function CookieConsentBanner() {
  const t = useT();
  const consent = useAnalyticsConsent();
  const [openOverride, setOpenOverride] = useState<boolean | null>(null);
  const open = openOverride ?? consent === "pending";
  const [reopened, setReopened] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const closeBanner = useAtomSet(closeBannerAtom);

  useEffect(() => {
    const show = () => {
      if (document.activeElement instanceof HTMLElement) {
        returnFocusRef.current = document.activeElement;
      }
      setOpenOverride(true);
      setReopened(true);
    };
    globalThis.addEventListener(REOPEN_EVENT, show);
    return () => {
      globalThis.removeEventListener(REOPEN_EVENT, show);
    };
  }, []);

  // A reopened banner takes focus so keyboard users land on the choices.
  useEffect(() => {
    if (open && reopened) sectionRef.current?.focus();
  }, [open, reopened]);

  // Publish the banner height so the page can scroll its last content and
  // focused fields clear of it.
  useEffect(() => {
    const section = sectionRef.current;
    if (!open || !section) return undefined;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      root.style.setProperty(
        "--cookie-banner-height",
        `${section.offsetHeight}px`,
      );
    });
    observer.observe(section);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--cookie-banner-height");
    };
  }, [open]);

  const submitConsent = useAtomSet(consentAtom);
  const respond = (status: "granted" | "denied") => {
    setOpenOverride(true);
    submitConsent(status);
    // React commits this click's update before PostHog's document click
    // listener records the click, so its dead-click check never sees the
    // banner close. Closing in the next task keeps the response measurable.
    // A reopened banner hands focus back to the control that opened it.
    closeBanner({
      close: () => {
        setOpenOverride(false);
      },
      restoreFocus: () => {
        returnFocusRef.current?.focus();
        returnFocusRef.current = null;
      },
    });
  };

  if (!open) {
    return null;
  }

  return (
    <>
      <div aria-hidden="true" className="h-(--cookie-banner-height)" />
      <section
        ref={sectionRef}
        tabIndex={-1}
        aria-labelledby="cookie-consent-title"
        className="fixed bottom-0 left-0 z-45 outline-none sm:bottom-4 sm:left-4 short:inset-x-0 short:bottom-0"
      >
        {/* Tighter side padding on phones leaves more room for page actions. */}
        {/* Short landscape screens get one row so forms stay visible. */}
        {/* A compact card keeps page content and calls to action visible. */}
        <div className="m-3 flex flex-col gap-3 rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg sm:max-w-sm short:m-2 short:max-w-none short:flex-row short:items-center">
          <div className="flex flex-1 flex-col gap-1">
            <h2 id="cookie-consent-title" className="sr-only">
              {t("cookies.title")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("cookies.description")}{" "}
              <Link
                to="/cookie-policy"
                hash="cookie-settings"
                className="text-foreground underline underline-offset-2"
              >
                {t("cookies.cookieSettings")}
              </Link>
            </p>
          </div>
          <div className="flex gap-2 short:shrink-0">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                respond("denied");
              }}
              variant="secondary"
              className="flex-1"
            >
              {t("cookies.decline")}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                respond("granted");
              }}
              className="flex-1"
            >
              {t("cookies.accept")}
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}

export { CookieConsentBanner };
