import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/demo-video")({
  beforeLoad: () => {
    // oxlint-disable-next-line effect-native/no-throw -- TanStack consumes this synchronous route signal. Returning it fails Start serialization.
    throw redirect({
      href: "https://www.youtube.com/watch?v=BD-xE8vbHtQ",
    });
  },
});
