import { isApiReference, splitLocalePath } from "@/lib/i18n";
import { SecureRandom } from "effect/crypto";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import { withRequestId } from "@/lib/request-id.server";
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
  // oxlint-disable-next-line effecttsgo/async-function -- Cloudflare Worker fetch entry point; TanStack Start's handler and the D1 request scope are Promise APIs.
  fetch: async (request: Request, env: Cloudflare.Env) => {
    if (request.method === "GET" || request.method === "HEAD") {
      const url = new URL(request.url);
      const { path } = splitLocalePath(url.pathname);
      if (isApiReference(path) && url.pathname !== path) {
        url.pathname = path;
        return Response.redirect(url, 308);
      }
    }
    const requestId = await runWebsiteEffect(
      SecureRandom.SecureRandom.use((random) => random.uuidV4()),
    );
    const sessions = createRequestSessions(env.DB, request);
    const originalResponse = await withRequestId(requestId, () =>
      runWithD1Database(sessions, () =>
        runWithDiscordLookupScope(() => handler.fetch(request)),
      ),
    );
    const response = new Response(originalResponse.body, originalResponse);
    response.headers.set("X-Request-Id", requestId);
    setReviewBookmark(request, response, sessions.reviews);

    for (const [key, value] of securityHeaders) {
      if (!response.headers.has(key)) {
        response.headers.set(key, value);
      }
    }

    return response;
  },
};

export default server;
