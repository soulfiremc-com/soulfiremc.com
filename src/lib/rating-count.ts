import type { Locale } from "@/lib/i18n";
import type { MessageKey } from "@/lib/messages";

// The site's locales have no "zero" or "two" forms.
const ratingCountKeys = {
  zero: "reviews.ratingCount.other",
  one: "reviews.ratingCount.one",
  two: "reviews.ratingCount.other",
  few: "reviews.ratingCount.few",
  many: "reviews.ratingCount.many",
  other: "reviews.ratingCount.other",
} as const satisfies Record<Intl.LDMLPluralRule, MessageKey>;

/** The plural form of "{count} ratings" for this locale. */
export function ratingCountKey(locale: Locale, count: number) {
  return ratingCountKeys[new Intl.PluralRules(locale).select(count)];
}
