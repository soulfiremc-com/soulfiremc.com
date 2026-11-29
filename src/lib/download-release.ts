import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import {
  createClientDownloads,
  createServerDownloads,
} from "@/lib/download-links";
import { getClientReleaseManifest, getServerVersion } from "@/lib/releases";

const latestReleaseLoader = createServerFn({ method: "GET" }).handler(
  async () => {
    const [clientManifest, serverVersionFile] = await Promise.all([
      getClientReleaseManifest().catch(() => null),
      getServerVersion().catch(() => undefined),
    ]);
    const serverVersion =
      serverVersionFile ?? clientManifest?.version.trim() ?? "latest";
    const clientVersion = clientManifest?.version.trim() ?? "latest";

    return {
      clientDownloads: createClientDownloads(clientManifest),
      releaseDate: clientManifest?.pub_date?.trim() || null,
      releaseName: clientVersion,
      serverDownloads: createServerDownloads(serverVersion),
    };
  },
);

/** The latest app and server release, shared by the home and download pages. */
export const latestReleaseQueryOptions = queryOptions({
  queryKey: ["download", "latest-release"],
  queryFn: () => latestReleaseLoader(),
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
});

/** Release page links until the latest release loads. */
export const fallbackReleaseData = {
  clientDownloads: createClientDownloads(null),
  releaseDate: null,
  releaseName: "latest",
  serverDownloads: createServerDownloads("latest"),
};
