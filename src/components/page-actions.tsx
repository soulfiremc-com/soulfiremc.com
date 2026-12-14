"use client";

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { buttonVariants } from "fumadocs-ui/components/ui/button";
import { Check, Copy } from "lucide-react";
import { copyPageAtom, copyPageStatusAtom } from "@/lib/copy-page-atoms";
import { useT } from "@/lib/i18n-react";

export function LLMCopyButton({
  /**
   * A URL to fetch the raw Markdown/MDX content of page
   */
  markdownUrl,
}: {
  markdownUrl: string;
}) {
  const t = useT();
  const copyAtom = copyPageAtom(markdownUrl);
  const isLoading = AsyncResult.isWaiting(useAtomValue(copyAtom));
  const copy = useAtomSet(copyAtom);
  // The fetch or both clipboard writes failing shows as `failed` instead of
  // an unhandled rejection and no feedback.
  const status = AsyncResult.getOrElse(
    useAtomValue(copyPageStatusAtom(markdownUrl)),
    () => "idle" as const,
  );

  return (
    <button
      disabled={isLoading}
      aria-busy={isLoading}
      className={buttonVariants({
        color: "secondary",
        size: "sm",
        className: "gap-2 [&_svg]:size-3.5 [&_svg]:text-fd-muted-foreground",
      })}
      onClick={() => {
        copy();
      }}
      type="button"
    >
      {status === "copied" ? <Check /> : <Copy />}
      <span aria-live="polite">
        {status === "copied"
          ? t("docs.copiedPage")
          : status === "failed"
            ? t("docs.copyPageFailed")
            : t("docs.copyPage")}
      </span>
    </button>
  );
}
