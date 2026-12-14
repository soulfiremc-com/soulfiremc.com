import { createFileRoute } from "@tanstack/react-router";
import { docsSearchIndex } from "@/lib/docs/search";
import { runWebsiteEffect } from "@/lib/effect-runtime";

export const Route = createFileRoute("/api/search")({
  server: {
    handlers: {
      GET: ({ request }) =>
        runWebsiteEffect(docsSearchIndex("en"), request.signal),
    },
  },
});
