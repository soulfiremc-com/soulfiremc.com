import { createFileRoute } from "@tanstack/react-router";
import { Effect } from "effect";
import { loadAvatar } from "@/lib/avatar-proxy";
import { runWebsiteEffect } from "@/lib/effect-runtime";

const noStore = (status: number) =>
  new Response(null, { status, headers: { "cache-control": "no-store" } });

export const Route = createFileRoute("/api/avatar/$userId")({
  server: {
    handlers: {
      // Serving the image from our origin keeps the email hash on the server
      // and keeps visitors' IP addresses away from Gravatar.
      GET: ({ params, request }) =>
        runWebsiteEffect(
          loadAvatar(params.userId).pipe(
            Effect.map((avatar) =>
              avatar
                ? new Response(avatar.body, {
                    headers: {
                      "content-type": avatar.contentType,
                      "cache-control": "public, max-age=86400",
                      "x-content-type-options": "nosniff",
                    },
                  })
                : noStore(404),
            ),
            // The avatar component shows the user's initials instead.
            Effect.catchCause((cause) =>
              Effect.logWarning("Avatar request failed", cause).pipe(
                Effect.as(noStore(502)),
              ),
            ),
          ),
          request.signal,
        ),
    },
  },
});
