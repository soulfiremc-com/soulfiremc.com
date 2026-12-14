import { createFileRoute } from "@tanstack/react-router";
import { Effect } from "effect";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import {
  isSameSiteRequest,
  parseOutboundClick,
  recordOutboundClick,
} from "@/lib/outbound-click-count";

// Pings and beacons ignore the response, so every result is an empty body.
const noContent = (status: number) => new Response(null, { status });

export const Route = createFileRoute("/api/outbound-click")({
  server: {
    handlers: {
      // Browsers send `ping` requests and beacons as POST. The handler reads
      // only the URL, never the body, IP address, user agent, or cookies.
      POST: ({ request }) => {
        if (!isSameSiteRequest(request.headers)) return noContent(403);
        const click = parseOutboundClick(new URL(request.url).searchParams);
        if (!click) return noContent(400);
        return runWebsiteEffect(
          recordOutboundClick(click).pipe(Effect.as(noContent(204))),
        );
      },
    },
  },
});
