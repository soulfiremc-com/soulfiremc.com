import { createFileRoute, redirect } from "@tanstack/react-router";
import { getRequiredEnv } from "@/lib/env";

export const Route = createFileRoute("/github")({
  beforeLoad: () => {
    // oxlint-disable-next-line effect-native/no-throw -- TanStack consumes this synchronous route signal. Returning it fails Start serialization.
    throw redirect({
      href: getRequiredEnv(
        import.meta.env.VITE_GITHUB_LINK,
        "VITE_GITHUB_LINK",
      ),
    });
  },
});
