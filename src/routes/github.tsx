import { createFileRoute, redirect } from "@tanstack/react-router";
import { getRequiredEnv } from "@/lib/env";

export const Route = createFileRoute("/github")({
  beforeLoad: () => {
    redirect({
      throw: true,
      href: getRequiredEnv(
        import.meta.env.VITE_GITHUB_LINK,
        "VITE_GITHUB_LINK",
      ),
    });
  },
});
