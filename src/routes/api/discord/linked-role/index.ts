import { createFileRoute } from "@tanstack/react-router";
import { setCookie } from "@tanstack/react-start/server";
import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { readEnvString } from "@/lib/discord";
import {
  getLinkedRoleAuthorizeUrl,
  getLinkedRoleResultUrl,
} from "@/lib/discord-linked-role";
import { runWebsiteEffect } from "@/lib/effect-runtime";

// Response.redirect() has immutable headers, and TanStack Start must append
// the state cookie to this response.
function redirect(location: string) {
  return new Response(null, { status: 302, headers: { Location: location } });
}

const startLinkedRole = Effect.fn("startLinkedRole")(
  function* (requestUrl: string) {
    const secureRandom = yield* SecureRandom.SecureRandom;
    const state = yield* secureRandom.uuidV4();
    const clientId = yield* readEnvString("DISCORD_CLIENT_ID");
    const authorizeUrl = getLinkedRoleAuthorizeUrl(clientId, state);
    if (!authorizeUrl) {
      yield* Effect.logError(
        "Discord linked role start failed: DISCORD_CLIENT_ID is not set",
      );
      return redirect(getLinkedRoleResultUrl("failed", requestUrl));
    }

    setCookie("discord_oauth_state", state, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      maxAge: 300,
      path: "/",
    });
    return redirect(authorizeUrl);
  },
  Effect.provideService(
    SecureRandom.SecureRandom,
    SecureRandom.make(SecureRandom.randomBytesUnsafe),
  ),
);

export const Route = createFileRoute("/api/discord/linked-role/")({
  server: {
    handlers: {
      GET: ({ request }) =>
        runWebsiteEffect(startLinkedRole(request.url), request.signal),
    },
  },
});
