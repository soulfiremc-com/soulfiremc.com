import { createFileRoute, redirect } from "@tanstack/react-router";

// Links to single entries of the removed resources directory.
export const Route = createFileRoute("/resources/$")({
  beforeLoad: () => {
    throw redirect({ href: "/docs/concepts/plugins", statusCode: 301 });
  },
});
