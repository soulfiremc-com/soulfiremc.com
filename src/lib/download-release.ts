import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import {
  createClientDownloads,
  createServerDownloads,
} from "@/lib/download-links";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import { latestReleaseEffect } from "@/lib/releases";

const latestReleaseLoader = createServerFn({ method: "GET" }).handler(() =>
  runWebsiteEffect(latestReleaseEffect, getRequest().signal),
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
