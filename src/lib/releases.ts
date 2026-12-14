import { Effect, Schema } from "effect";
import { requestJson, requestText } from "@/lib/backend-http";
import {
  createClientDownloads,
  createServerDownloads,
} from "@/lib/download-links";

const CLIENT_LATEST_JSON_URL =
  "https://github.com/soulfiremc-com/SoulFireClient/releases/latest/download/latest.json";
const SERVER_VERSION_URL =
  "https://raw.githubusercontent.com/soulfiremc-com/SoulFireClient/refs/heads/main/soulfire-server-version.txt";

const clientReleaseManifestSchema = Schema.Struct({
  version: Schema.String.check(Schema.isPattern(/\S/u)),
  pub_date: Schema.optionalKey(Schema.String),
});

export const clientReleaseManifestEffect = requestJson(
  CLIENT_LATEST_JSON_URL,
  clientReleaseManifestSchema,
);

export const serverVersionEffect = requestText(SERVER_VERSION_URL).pipe(
  Effect.map((version) => version.trim() || undefined),
);

/**
 * The latest app and server release. A failed lookup falls back to the
 * release page links instead of failing the page.
 */
export const latestReleaseEffect = Effect.all(
  [
    clientReleaseManifestEffect.pipe(
      Effect.catchCause(() => Effect.succeed(null)),
    ),
    serverVersionEffect.pipe(Effect.catchCause(() => Effect.undefined)),
  ],
  { concurrency: "unbounded" },
).pipe(
  Effect.map(([clientManifest, serverVersionFile]) => {
    const serverVersion =
      serverVersionFile ?? clientManifest?.version.trim() ?? "latest";
    const clientVersion = clientManifest?.version.trim() ?? "latest";

    return {
      clientDownloads: createClientDownloads(clientManifest),
      releaseDate: clientManifest?.pub_date?.trim() || null,
      releaseName: clientVersion,
      serverDownloads: createServerDownloads(serverVersion),
    };
  }),
  Effect.withSpan("Releases.latest"),
);
