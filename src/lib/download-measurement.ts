import type { ClientDownloadArch, ClientDownloadOs } from "./download-links";

/** The page whose button started the download. */
export type DownloadSource = "download_page" | "home_page";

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
}) {
  const url = new URL(href);
  const properties = {
    operating_system: os,
    architecture,
    source,
    retry,
  };

  if (
    url.origin === "https://flathub.org" &&
    url.pathname === "/apps/com.soulfiremc.soulfire"
  ) {
    return { event: "installer_store_opened", properties };
  }

  const release =
    /^\/soulfiremc-com\/SoulFireClient\/releases\/download\/([^/]+)\/SoulFire-[^/]+\.(exe|dmg)$/u.exec(
      url.pathname,
    );
  if (url.origin === "https://github.com" && release) {
    return {
      event: "installer_download_clicked",
      properties: { ...properties, release_version: release[1] },
    };
  }

  if (
    url.origin === "https://github.com" &&
    url.pathname === "/soulfiremc-com/SoulFireClient/releases/latest"
  ) {
    return { event: "installer_releases_opened", properties };
  }

  return null;
}
