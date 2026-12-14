import { createFileRoute } from "@tanstack/react-router";
import { isLocale } from "@/lib/i18n";
import { docsSearchIndex } from "@/lib/docs/search";
import { runWebsiteEffect } from "@/lib/effect-runtime";

export const Route = createFileRoute("/api/search-index/$lang")({
  server: {
    handlers: {
      GET: ({ params, request }) =>
        isLocale(params.lang)
          ? runWebsiteEffect(docsSearchIndex(params.lang), request.signal)
          : new Response(null, { status: 404 }),
    },
  },
});
