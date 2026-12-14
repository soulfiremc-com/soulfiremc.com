import handler from "@tanstack/react-start/server-entry";
import { runWithD1Database } from "@/lib/db";
import { createRequestSessions, setReviewBookmark } from "@/lib/db/replication";
import { runWithDiscordLookupScope } from "@/lib/discord";

// Keep in sync with the `/*` block in public/_headers, which covers
// prerendered pages and other static assets that skip this Worker.
const securityHeaders = [
  ["X-DNS-Prefetch-Control", "on"],
  ["X-XSS-Protection", "0"],
  ["X-Frame-Options", "SAMEORIGIN"],
  ["X-Content-Type-Options", "nosniff"],
  ["Strict-Transport-Security", "max-age=31536000"],
  [
    "Content-Security-Policy",
    "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; upgrade-insecure-requests",
  ],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  [
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), browsing-topics=()",
  ],
  ["Cross-Origin-Opener-Policy", "same-origin-allow-popups"],
] as const;

const server = {
  fetch: (request: Request, env: Cloudflare.Env) =>
    Promise.resolve().then(() => {
      const sessions = createRequestSessions(env.DB, request);
      return Promise.resolve(
        runWithD1Database(sessions, () =>
          runWithDiscordLookupScope(() => handler.fetch(request)),
        ),
      ).then((originalResponse) => {
        const response = new Response(originalResponse.body, originalResponse);
        setReviewBookmark(request, response, sessions.reviews);

        for (const [key, value] of securityHeaders) {
          if (!response.headers.has(key)) {
            response.headers.set(key, value);
          }
        }

        return response;
      });
    }),
};

export default server;
