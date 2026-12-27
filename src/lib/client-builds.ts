import {
  type ClientDownloadArch,
  type ClientDownloadOs,
  CLIENT_RELEASES_URL,
  FLATHUB_URL,
  clientInstallerVersion,
  isReleaseAssetUrl,
  type DownloadLinkMap,
} from "@/lib/download-links";

export const OS_LABELS = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
} as const satisfies Record<ClientDownloadOs, string>;

export const OS_ICONS = {
  windows: "/platform/windows.png",
  macos: "/platform/macos.png",
  linux: "/platform/linux.png",
} as const satisfies Record<ClientDownloadOs, string>;

// The usual CPU for each system when the browser does not report one.
export const PREFERRED_CPU = {
  windows: "x64",
  macos: "arm64",
  linux: "x64",
} as const satisfies Record<ClientDownloadOs, ClientDownloadArch>;

export type ClientBuild = {
  os: ClientDownloadOs;
  cpu: ClientDownloadArch;
  label: string;
};

// Flathub serves every CPU, so Linux has one entry.
export const CLIENT_BUILDS: ClientBuild[] = [
  { os: "windows", cpu: "x64", label: "Windows (x64)" },
  { os: "windows", cpu: "arm64", label: "Windows (ARM64)" },
  { os: "macos", cpu: "arm64", label: "macOS (Apple Silicon)" },
  { os: "macos", cpu: "x64", label: "macOS (Intel)" },
  { os: "linux", cpu: "x64", label: "Linux (Flathub)" },
];

// 2.10.9 requests a Windows ARM64 runtime that Temurin does not publish.
export function needsWindowsArmJavaHelp(
  build: ClientBuild | null,
  version: string | undefined,
) {
  return (
    build?.os === "windows" && build.cpu === "arm64" && version === "2.10.9"
  );
}

export function releaseLinkProps(href: string) {
  // Without a resolved version the link is a release page, not a file.
  return isReleaseAssetUrl(href)
    ? { download: "" }
    : { target: "_blank", rel: "noopener noreferrer" };
}

/** A release list is one fallback, even when four builds point to it. */
export function resolveClientBuilds(
  primary: ClientBuild | null,
  links: DownloadLinkMap,
) {
  const primaryHref = primary
    ? links[primary.os][primary.cpu]
    : CLIENT_RELEASES_URL;
  const primaryVersion = primary
    ? clientInstallerVersion(primaryHref, primary.os, primary.cpu)
    : undefined;
  const primaryResolved =
    primaryVersion !== undefined ||
    (primary?.os === "linux" && primaryHref === FLATHUB_URL);
  const otherBuilds = CLIENT_BUILDS.filter(
    (item) =>
      (item.os !== primary?.os || item.cpu !== primary.cpu) &&
      links[item.os][item.cpu] !== CLIENT_RELEASES_URL,
  );
  return { primary, primaryHref, primaryVersion, primaryResolved, otherBuilds };
}
