import { createFileRoute, redirect } from "@tanstack/react-router";
import { getRequiredEnv } from "@/lib/env";

export const Route = createFileRoute("/discord")({
  beforeLoad: () => {
    redirect({
      throw: true,
      href: getRequiredEnv(
        import.meta.env.VITE_DISCORD_LINK,
        "VITE_DISCORD_LINK",
      ),
    });
  },
});
