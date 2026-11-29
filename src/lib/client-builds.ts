import type {
  ClientDownloadArch,
  ClientDownloadOs,
} from "@/lib/download-links";
import { isReleaseAssetUrl } from "@/lib/download-links";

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

export function releaseLinkProps(href: string) {
  // Without a resolved version the link is a release page, not a file.
  return isReleaseAssetUrl(href)
    ? { download: "" }
    : { target: "_blank", rel: "noopener noreferrer" };
}
