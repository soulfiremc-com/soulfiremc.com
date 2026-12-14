import { createFileRoute, notFound, Outlet } from "@tanstack/react-router";
import { Effect } from "effect";
import { SiteShell } from "@/components/site-shell";
import { hasAdminRole } from "@/lib/auth/roles";
import { translate } from "@/lib/messages";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import { requireRouteSession } from "@/lib/route-session";

export const Route = createFileRoute("/admin")({
  beforeLoad: ({ context: { queryClient }, location }) =>
    runWebsiteEffect(
      Effect.gen(function* () {
        const session = yield* requireRouteSession(
          { queryClient },
          location.href,
        );

        // The server checks every admin request. This only keeps other users
        // (including an admin who is impersonating someone) out of the shell.
        // The client session type does not include admin plugin fields.
        const role = "role" in session.user ? session.user.role : null;
        if (!hasAdminRole(typeof role === "string" ? role : null)) {
          return yield* Effect.fail(notFound());
        }

        return { session };
      }),
    ),
  head: () => ({
    meta: [
      // Admin pages have no locale prefix, so they render in English.
      {
        title: `${translate("en", "authUi.admin.admin")} - ${translate("en", "common.brand")}`,
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminLayout,
});

function AdminLayout() {
  return (
    <SiteShell>
      <main className="mx-auto w-full max-w-(--fd-layout-width) p-4 md:p-6">
        <Outlet />
      </main>
    </SiteShell>
  );
}
