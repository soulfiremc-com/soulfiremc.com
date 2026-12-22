import { useAtomSet } from "@effect/atom-react";
import { websiteRuntime } from "@/lib/atom-runtime";
import { Effect } from "effect";
import { useEffect, useState } from "react";
import { trackClientDownload } from "@/lib/analytics";
import {
  CLIENT_BUILDS,
  type ClientBuild,
  PREFERRED_CPU,
} from "@/lib/client-builds";
import {
  type ClientDownloadArch,
  type ClientDownloadOs,
  CLIENT_RELEASES_URL,
  type DownloadLinkMap,
  FLATHUB_URL,
  isReleaseAssetUrl,
} from "@/lib/download-links";
import type { DownloadSource } from "@/lib/analytics-events";
import {
  detectDownloadCpuFromHints,
  detectDownloadPlatform,
} from "@/lib/download-platform";

const cpuHintAtom = websiteRuntime.fn(
  ({
    mobile,
    resolve,
  }: {
    mobile: boolean;
    resolve: (cpu: ClientDownloadArch | null) => void;
  }) =>
    (mobile
      ? Effect.succeed(null)
      : detectDownloadCpuFromHints(globalThis.navigator)
    ).pipe(Effect.map(resolve)),
);
type Platform =
  | { status: "pending" }
  | { status: "mobile" }
  | { status: "unknown" }
  | { status: "desktop"; os: ClientDownloadOs; cpu: ClientDownloadArch };

/**
 * The visitor's platform. Pages are prerendered, so it is known only after
 * hydration. A preferred OS or CPU, such as from a link, overrides detection.
 */
function useDownloadPlatform(preferred: {
  os?: ClientDownloadOs | undefined;
  cpu?: ClientDownloadArch | undefined;
}): Platform {
  const detectCpu = useAtomSet(cpuHintAtom);
  const [platform, setPlatform] = useState<Platform>({ status: "pending" });

  useEffect(() => {
    let cancelled = false;
    const detected = detectDownloadPlatform(globalThis.navigator);
    // Phones cannot run the installers. A link with ?os= still shows one.
    const mobile = detected.mobile && !preferred.os;
    detectCpu({
      mobile,
      resolve: (cpu) => {
        if (cancelled) return;
        if (mobile) {
          setPlatform({ status: "mobile" });
          return;
        }
        const os = preferred.os ?? detected.os;
        if (!os) {
          setPlatform({ status: "unknown" });
          return;
        }
        // This computer's CPU only applies to its own operating system.
        const detectedCpu = os === detected.os ? (cpu ?? detected.cpu) : null;
        setPlatform({
          status: "desktop",
          os,
          cpu: preferred.cpu ?? detectedCpu ?? PREFERRED_CPU[os],
        });
      },
    });
    return () => {
      cancelled = true;
    };
  }, [detectCpu, preferred.os, preferred.cpu]);

  return platform;
}

export type StartedDownload = { build: ClientBuild; href: string };

/**
 * The installer for this visitor, the other builds, and the thank-you dialog
 * state that opens when a download starts.
 */
export function useClientDownloads({
  links,
  source,
  preferred = {},
}: {
  links: DownloadLinkMap;
  source: DownloadSource;
  preferred?: {
    os?: ClientDownloadOs | undefined;
    cpu?: ClientDownloadArch | undefined;
  };
}) {
  const platform = useDownloadPlatform(preferred);
  const [started, setStarted] = useState<StartedDownload | null>(null);
  const [thanksOpen, setThanksOpen] = useState(false);

  const start = (build: ClientBuild, href: string) => {
    trackClientDownload({
      os: build.os,
      architecture: build.cpu,
      href,
      source,
    });
    setStarted({ build, href });
    setThanksOpen(true);
  };

  const primary =
    platform.status === "desktop"
      ? (CLIENT_BUILDS.find(
          (build) =>
            build.os === platform.os &&
            (build.os === "linux" || build.cpu === platform.cpu),
        ) ?? null)
      : null;
  const primaryHref = primary
    ? links[primary.os][primary.cpu]
    : CLIENT_RELEASES_URL;

  return {
    mobile: platform.status === "mobile",
    primary,
    primaryHref,
    // The link is a real installer or the Flathub page, not the release list.
    primaryResolved:
      primary !== null &&
      (isReleaseAssetUrl(primaryHref) || primaryHref === FLATHUB_URL),
    otherBuilds: CLIENT_BUILDS.filter((build) => build !== primary),
    start,
    // Props for one ClientDownloadDialog on the page.
    dialog: {
      started,
      source,
      open: thanksOpen,
      onOpenChange: setThanksOpen,
    },
  };
}

export type ClientDownloads = ReturnType<typeof useClientDownloads>;
