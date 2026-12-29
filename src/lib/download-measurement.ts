import type { AnalyticsEventCatalog, DownloadSource } from "./analytics-events";
import {
  CLIENT_RELEASES_URL,
  clientReleasePage,
  FLATHUB_URL,
  clientInstallerVersion,
  type ClientDownloadArch,
  type ClientDownloadOs,
} from "./download-links";

type DownloadEventName =
  | "installer_download_clicked"
  | "installer_store_opened"
  | "installer_releases_opened";

/** One installer event with the properties the catalog defines for it. */
type ClientDownloadMeasurement = {
  [Event in DownloadEventName]: {
    event: Event;
    properties: AnalyticsEventCatalog[Event];
  };
}[DownloadEventName];

export function getClientDownloadMeasurement({
  os,
  architecture,
  href,
  source,
  retry = false,
}: {
  os: ClientDownloadOs;
  architecture: ClientDownloadArch;
  href: string;
  source: DownloadSource;
  retry?: boolean;
}): ClientDownloadMeasurement | null {
  const properties = {
    operating_system: os,
    architecture,
    source,
    retry,
  };

  if (os === "linux" && href === FLATHUB_URL) {
    // Flathub chooses the architecture. A link to its listing cannot tell us the CPU.
    return {
      event: "installer_store_opened",
      properties: { operating_system: os, source, retry },
    };
  }

  const version = clientInstallerVersion(href, os, architecture);
  if (version) {
    return {
      event: "installer_download_clicked",
      properties: { ...properties, release_version: version },
    };
  }
  if (
    href === CLIENT_RELEASES_URL ||
    href === clientReleasePage(href.split("/").at(-1))
  ) {
    return { event: "installer_releases_opened", properties };
  }

  return null;
}
