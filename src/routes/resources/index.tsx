import { createFileRoute, redirect } from "@tanstack/react-router";

// The resources directory was removed. Its plugins live in the docs now.
export const Route = createFileRoute("/resources/")({
  beforeLoad: () => {
    // oxlint-disable-next-line effect-native/no-throw -- TanStack consumes this synchronous route signal. Returning it fails Start serialization.
    throw redirect({ href: "/docs/concepts/plugins", statusCode: 301 });
  },
});
