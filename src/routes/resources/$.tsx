import { createFileRoute, redirect } from "@tanstack/react-router";

// Links to single entries of the removed resources directory.
export const Route = createFileRoute("/resources/$")({
  beforeLoad: () => {
    // oxlint-disable-next-line effect-native/no-throw -- TanStack consumes this synchronous route signal. Returning it fails Start serialization.
    throw redirect({ href: "/docs/concepts/plugins", statusCode: 301 });
  },
});
