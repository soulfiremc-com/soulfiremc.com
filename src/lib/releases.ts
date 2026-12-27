import { Effect, Schema } from "effect";
import { requestJson, requestText } from "@/lib/backend-http";
import {
  createClientDownloads,
  createServerDownloads,
  releaseVersion,
} from "@/lib/download-links";

const CLIENT_LATEST_JSON_URL =
  "https://github.com/soulfiremc-com/SoulFireClient/releases/latest/download/latest.json";
const SERVER_VERSION_URL =
  "https://raw.githubusercontent.com/soulfiremc-com/SoulFireClient/refs/heads/main/soulfire-server-version.txt";

const clientReleaseManifestSchema = Schema.Struct({
  version: Schema.String.check(
    Schema.makeFilter((value) => releaseVersion(value) !== undefined),
  ),
  pub_date: Schema.optionalKey(Schema.String),
});

export const clientReleaseManifestEffect = requestJson(
  CLIENT_LATEST_JSON_URL,
  clientReleaseManifestSchema,
);

export const serverVersionEffect = requestText(SERVER_VERSION_URL).pipe(
  Effect.map(releaseVersion),
);

/**
 * The latest app and server release. A failed lookup falls back to the
 * release page links instead of failing the page.
 */
export const latestReleaseEffect = Effect.all(
  [
    clientReleaseManifestEffect.pipe(Effect.orElseSucceed(() => null)),
    serverVersionEffect.pipe(Effect.orElseSucceed(() => undefined)),
  ],
  { concurrency: "unbounded" },
).pipe(
  Effect.map(([clientManifest, serverVersionFile]) => {
    // Server and desktop builds have different tags. Never infer one from the other.
    const serverVersion = serverVersionFile ?? "latest";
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
