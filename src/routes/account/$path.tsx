import { Effect, Record as EffectRecord } from "effect";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { Settings } from "@/components/auth/settings/settings";
import { SiteShell } from "@/components/site-shell";
import { AUTH_UI_VIEW_PATHS } from "@/lib/auth-ui-config";
import { authPageTitle } from "@/lib/auth-ui-titles";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import { requireRouteSession } from "@/lib/route-session";

const validAccountPathSegments = new Set(
  EffectRecord.values<string, string | undefined>(AUTH_UI_VIEW_PATHS.settings),
);

export const Route = createFileRoute("/account/$path")({
  beforeLoad: ({ params: { path }, context: { queryClient }, location }) =>
    runWebsiteEffect(
      Effect.gen(function* () {
        if (!validAccountPathSegments.has(path)) {
          return yield* Effect.fail(notFound());
        }
        const session = yield* requireRouteSession(
          { queryClient },
          location.href,
        );
        return { session };
      }),
    ),
  head: ({ params: { path } }) => ({
    meta: [
      { title: authPageTitle(path, "en") },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AccountPage,
});

function AccountPage() {
  const { path } = Route.useParams();

  return (
    <SiteShell>
      <main className="mx-auto max-w-(--fd-layout-width) p-4 md:p-6">
        <Settings path={path} />
      </main>
    </SiteShell>
  );
}
