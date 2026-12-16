import { Effect } from "effect";
import {
  createFileRoute,
  notFound,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import { isLocale, localizePath } from "@/lib/i18n";

export const Route = createFileRoute("/{-$lang}")({
  beforeLoad: ({ params, location }) => {
    if (params.lang && !isLocale(params.lang)) {
      return runWebsiteEffect(Effect.fail(notFound()));
    }
    if (params.lang === "en") {
      // `pathname` and `hash` are decoded. A decoded non-ASCII character
      // cannot go in the Location header, and a decoded `%3F` or `%23` would
      // change the target, so keep the encoded `href`.
      return runWebsiteEffect(
        Effect.fail(
          redirect({
            href: localizePath(location.href, "en"),
            statusCode: 308,
          }),
        ),
      );
    }
    return undefined;
  },
  component: Outlet,
});
