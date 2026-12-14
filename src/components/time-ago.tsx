"use client";

import { DateTime, Option } from "effect";
import { useLocale } from "@/lib/i18n-react";
import buildFormatter from "react-timeago/lib/formatters/buildFormatter";
import de from "react-timeago/lib/language-strings/de";
import pl from "react-timeago/lib/language-strings/pl";
import ru from "react-timeago/lib/language-strings/ru";
import TimeAgo, { type Props } from "react-timeago";
import { useHydrated } from "@tanstack/react-router";

const formatters = {
  de: buildFormatter(de),
  pl: buildFormatter(pl),
  ru: buildFormatter(ru),
};

export function CustomTimeAgo(props: Props) {
  const locale = useLocale();
  const mounted = useHydrated();

  if (!mounted) {
    const date = DateTime.make(props.date);
    if (Option.isNone(date)) {
      return null;
    }

    return (
      // Server and browser ICU data can format the same date with different
      // whitespace. The relative time replaces this text after mount anyway.
      <time dateTime={DateTime.formatIso(date.value)} suppressHydrationWarning>
        {DateTime.formatUtc(date.value, {
          locale,
          dateStyle: "medium",
          timeStyle: "short",
        })}
      </time>
    );
  }

  return (
    <TimeAgo
      {...props}
      formatter={locale === "en" ? undefined : formatters[locale]}
    />
  );
}
