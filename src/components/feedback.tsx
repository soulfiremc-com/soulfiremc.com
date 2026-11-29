"use client";

import { useT } from "@/lib/i18n-react";

import { useLocation } from "@tanstack/react-router";
import {
  Collapsible,
  CollapsibleContent,
} from "fumadocs-ui/components/ui/collapsible";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import {
  type SubmitEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { captureAnalyticsEvent } from "@/lib/integrations/posthog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type PageFeedback = {
  opinion: "good" | "bad";
  message: string;
};

function subscribeToFeedback(onChange: () => void) {
  globalThis.addEventListener("storage", onChange);
  return () => {
    globalThis.removeEventListener("storage", onChange);
  };
}

function readFeedback(storageKey: string): string | null {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function parseFeedback(item: string | null): PageFeedback | null {
  if (!item) return null;
  try {
    const value: unknown = JSON.parse(item);
    if (
      typeof value === "object" &&
      value !== null &&
      "opinion" in value &&
      (value.opinion === "good" || value.opinion === "bad") &&
      "message" in value &&
      typeof value.message === "string"
    ) {
      return { opinion: value.opinion, message: value.message };
    }
  } catch {
    // Ignore stored feedback that cannot be parsed.
  }
  return null;
}

export function Feedback() {
  const url = useLocation({ select: (location) => location.pathname });
  return <FeedbackForm key={url} url={url} />;
}

function FeedbackForm({ url }: { url: string }) {
  const t = useT();
  const storageKey = `docs-feedback-${url}`;
  const savedFeedback = useSyncExternalStore(
    subscribeToFeedback,
    () => readFeedback(storageKey),
    () => null,
  );
  const [feedbackOverride, setFeedbackOverride] =
    useState<PageFeedback | null>();
  const previous =
    feedbackOverride === undefined
      ? parseFeedback(savedFeedback)
      : feedbackOverride;
  const [opinion, setOpinion] = useState<"good" | "bad" | null>(null);
  const [message, setMessage] = useState("");
  // Submitting replaces the focused form, so focus moves to the thank-you note.
  const focusThanksRef = useRef(false);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (opinion === null) return;

    const feedback: PageFeedback = { opinion, message };
    captureAnalyticsEvent("on_rate_docs", { ...feedback });
    focusThanksRef.current = true;
    setFeedbackOverride(feedback);
    setMessage("");
    setOpinion(null);

    try {
      localStorage.setItem(storageKey, JSON.stringify(feedback));
    } catch {
      // Capturing feedback does not depend on browser storage.
    }
  }

  const activeOpinion = previous?.opinion ?? opinion;

  return (
    <Collapsible
      open={opinion !== null || previous !== null}
      onOpenChange={(v) => {
        if (!v) setOpinion(null);
      }}
      className="border-y py-3"
    >
      <div className="flex flex-row items-center gap-2">
        <p className="pe-2 text-sm font-medium">{t("common.howIsThisPage")}</p>
        <ToggleGroup
          aria-label={t("common.howIsThisPage")}
          value={activeOpinion ? [activeOpinion] : []}
          onValueChange={([value]) => {
            if (previous !== null) return;
            // Pressing the active option again cancels the rating.
            setOpinion(value === "good" || value === "bad" ? value : null);
          }}
          spacing={2}
        >
          <ToggleGroupItem
            value="good"
            disabled={previous !== null}
            className="rounded-full data-pressed:[&_svg]:fill-current"
          >
            <ThumbsUp data-icon="inline-start" />
            {t("common.good")}
          </ToggleGroupItem>
          <ToggleGroupItem
            value="bad"
            disabled={previous !== null}
            className="rounded-full data-pressed:[&_svg]:fill-current"
          >
            <ThumbsDown data-icon="inline-start" />
            {t("common.bad")}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <CollapsibleContent className="mt-3">
        {previous ? (
          <div className="flex flex-col items-center gap-3 rounded-xl bg-fd-card px-3 py-6 text-center text-sm text-fd-muted-foreground">
            <p
              tabIndex={-1}
              className="outline-none"
              ref={(element) => {
                if (element && focusThanksRef.current) {
                  focusThanksRef.current = false;
                  element.focus();
                }
              }}
            >
              {t("common.thankYouForYourFeedback")}
            </p>
            <div className="flex flex-row items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setOpinion(previous.opinion);
                  setFeedbackOverride(null);
                  try {
                    localStorage.removeItem(storageKey);
                  } catch {
                    // The form can still be submitted again.
                  }
                }}
              >
                {t("common.submitAgain")}
              </Button>
            </div>
          </div>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={submit}>
            <Textarea
              autoFocus
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
              }}
              className="min-h-24 resize-none bg-fd-secondary text-fd-secondary-foreground placeholder:text-fd-muted-foreground"
              aria-label={t("common.leaveYourFeedback")}
              placeholder={t("common.leaveYourFeedback")}
              onKeyDown={(e) => {
                if (!e.shiftKey && e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <Button type="submit" variant="outline" className="w-fit">
              {t("common.submit")}
            </Button>
          </form>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
