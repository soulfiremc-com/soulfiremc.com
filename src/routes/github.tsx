import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/github")({
  loader: () => redirect({ href: import.meta.env.VITE_GITHUB_LINK }),
});
