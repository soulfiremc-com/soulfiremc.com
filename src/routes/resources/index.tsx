import { createFileRoute, redirect } from "@tanstack/react-router";

// The resources directory was removed. Its plugins live in the docs now.
export const Route = createFileRoute("/resources/")({
  loader: () => redirect({ href: "/docs/concepts/plugins", statusCode: 301 }),
});
