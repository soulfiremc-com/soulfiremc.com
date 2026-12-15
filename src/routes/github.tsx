import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/github")({
  beforeLoad: () => {
    redirect({
      throw: true,
      href: import.meta.env.VITE_GITHUB_LINK,
    });
  },
});
