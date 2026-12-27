import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useDetectedBuild } from "@/hooks/use-client-downloads";
import { useHydratedQueryResult } from "@/hooks/use-hydrated-query-result";
import { latestReleaseQueryOptions } from "@/lib/download-release";
import { getClientReleaseNotesUrl, releaseVersion } from "@/lib/download-links";
import { useT } from "@/lib/i18n-react";

/** Link to the detected build while keeping every platform guide available. */
export function DesktopRelease() {
  const t = useT();
  const build = useDetectedBuild();
  const { data } = useHydratedQueryResult(useQuery(latestReleaseQueryOptions));
  const version = releaseVersion(data?.releaseName);
  return (
    <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <Link
        to="/{-$lang}/download"
        search={build ? { os: build.os, cpu: build.cpu } : {}}
      >
        {t("download.title")}
        {build ? ` · ${build.label}` : null}
      </Link>
      <a
        href={getClientReleaseNotesUrl(version)}
        target="_blank"
        rel="noopener noreferrer"
      >
        {version ? `GitHub · v${version}` : t("download.openReleases")}
      </a>
    </p>
  );
}
