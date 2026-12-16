import { DateTime, Option } from "effect";

const blogDateFormat = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/**
 * Formats a front-matter date. Dates are calendar days stored as UTC
 * midnight, so formatting in the viewer's time zone would shift them by a day
 * and make the client render differ from the server render.
 */
export function formatBlogDate(value: string | Date) {
  return Option.match(DateTime.make(value), {
    onSome: (instant) => blogDateFormat.format(DateTime.toEpochMillis(instant)),
    onNone: () => "",
  });
}

/** The UTC ISO instant for a blog post's `<time datetime>`. */
export function formatBlogDateIso(value: string | Date) {
  return DateTime.make(value).pipe(
    Option.map(DateTime.formatIso),
    Option.getOrUndefined,
  );
}
