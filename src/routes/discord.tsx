import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/discord")({
  loader: () => redirect({ href: import.meta.env.VITE_DISCORD_LINK }),
});
