import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/discord")({
  beforeLoad: () => {
    redirect({
      throw: true,
      href: import.meta.env.VITE_DISCORD_LINK,
    });
  },
});
