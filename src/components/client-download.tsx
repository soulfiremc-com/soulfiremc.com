import { Link } from "@tanstack/react-router";
import { Download } from "lucide-react";
import type { ReactNode } from "react";
import { Image } from "@/components/image";
import { TranslatedMessage } from "@/components/translated-message";
import { Button } from "@/components/ui/button";
import {
  Credenza,
  CredenzaBody,
  CredenzaClose,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@/components/ui/credenza";
import type { ClientDownloads } from "@/hooks/use-client-downloads";
import { trackClientDownload } from "@/lib/analytics";
import {
  OS_ICONS,
  OS_LABELS,
  releaseLinkProps,
  needsWindowsArmJavaHelp,
} from "@/lib/client-builds";
import type { ClientDownloadOs } from "@/lib/download-links";
import {
  clientReleasePage,
  isReleaseAssetUrl,
  clientInstallerVersion,
} from "@/lib/download-links";
import { useT } from "@/lib/i18n-react";
import { cn } from "@/lib/utils";

/** A link that starts the download even before hydration finishes. */
export function PrimaryDownloadLink({
  downloads: { primary, primaryHref, primaryResolved, start },
  className,
  pendingLabel,
  pendingIcon,
}: {
  downloads: ClientDownloads;
  className?: string;
  pendingLabel: ReactNode;
  pendingIcon: ReactNode;
}) {
  const t = useT();
  return (
    <a
      // Shares the button hooks that page layouts use for sizing.
      data-slot="button"
      href={primaryHref}
      {...releaseLinkProps(primaryHref)}
      onClick={() => {
        // Before detection settles, the link opens the release page.
        if (primary) start(primary, primaryHref);
      }}
      className={className}
    >
      {primary && primaryResolved ? (
        <Image
          src={OS_ICONS[primary.os]}
          alt=""
          width={24}
          height={24}
          data-icon="inline-start"
          className="size-5"
        />
      ) : (
        pendingIcon
      )}
      {primary && primaryResolved
        ? t("download.downloadFor", { os: OS_LABELS[primary.os] })
        : pendingLabel}
    </a>
  );
}

/** Keep the same installation and recovery destinations on both entry pages. */
export function ClientInstallSupport({
  downloads,
  home = false,
}: {
  downloads: ClientDownloads;
  home?: boolean;
}) {
  const t = useT();
  const { primary, primaryVersion } = downloads;
  return (
    <div
      className={cn(
        "flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground",
        home && "justify-center",
      )}
    >
      {primary && (
        <span>
          {primary.label}
          {home && primaryVersion ? ` · v${primaryVersion}` : null}
        </span>
      )}
      {home && downloads.primaryResolved && (
        <Link
          to="/{-$lang}/download"
          className="underline underline-offset-4 hover:text-foreground"
        >
          {t("home.otherPlatforms")}
        </Link>
      )}
      <Link
        to="/{-$lang}/docs/$"
        params={{ _splat: primary ? `start-here/${primary.os}` : "start-here" }}
        className="underline underline-offset-4 hover:text-foreground"
      >
        {t("download.installGuide")}
      </Link>
      <StartupHelpLink />
      {needsWindowsArmJavaHelp(primary, primaryVersion) && <WindowsArmHelp />}
    </div>
  );
}

function WindowsArmHelp() {
  const t = useT();
  return (
    <Link
      to="/{-$lang}/docs/$"
      params={{ _splat: "start-here/windows" }}
      hash="windows-arm64"
      className="text-sm text-foreground underline underline-offset-4"
    >
      {t("download.windowsArmJavaHelp")}
    </Link>
  );
}

function StartupHelpLink() {
  const t = useT();
  return (
    <Link
      to="/{-$lang}/docs/$"
      params={{ _splat: "troubleshooting/launcher" }}
      className="underline underline-offset-4 hover:text-foreground"
    >
      {t("download.startupHelp")}
    </Link>
  );
}

/** Explain installation steps after the visitor chooses a file or store. */
export function ClientDownloadDialog({
  dialog: { started, source, open, onOpenChange, markRetried },
}: {
  dialog: ClientDownloads["dialog"];
}) {
  const t = useT();
  if (!started) return null;
  const { build, href } = started;
  const osLabel = OS_LABELS[build.os];
  const version = clientInstallerVersion(href, build.os, build.cpu);
  const releasePage = clientReleasePage(version);
  return (
    <Credenza open={open} onOpenChange={onOpenChange}>
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle className="flex items-center gap-2">
            <Download className="size-5 shrink-0" />
            {build.label}
            {version ? ` · v${version}` : null}
          </CredenzaTitle>
          <CredenzaDescription aria-live="polite">
            {started.retried ? (
              <TranslatedMessage
                text="download.checkDownloads"
                values={{ file: <strong>{href.split("/").at(-1)}</strong> }}
              />
            ) : isReleaseAssetUrl(href) ? (
              <TranslatedMessage
                text="download.yourDownloadShouldStartShortlyIfItDoesnT"
                values={{
                  retry: (
                    <a
                      href={href}
                      onClick={() => {
                        markRetried();
                        trackClientDownload({
                          os: build.os,
                          architecture: build.cpu,
                          href,
                          source,
                          retry: true,
                        });
                      }}
                      className="text-primary underline"
                      {...releaseLinkProps(href)}
                    >
                      {t("download.retryTheDownload")}
                    </a>
                  ),
                }}
              />
            ) : (
              t("download.finishInTheNewTab")
            )}
          </CredenzaDescription>
        </CredenzaHeader>
        <CredenzaBody>
          <div className="flex flex-col gap-5 py-3">
            {needsWindowsArmJavaHelp(build, version) && <WindowsArmHelp />}
            <DownloadNextSteps os={build.os} osLabel={osLabel} />
            <div className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-3 text-sm text-muted-foreground">
              <StartupHelpLink />
              {isReleaseAssetUrl(href) && (
                <a
                  href={releasePage}
                  {...releaseLinkProps(releasePage)}
                  className="underline underline-offset-4 hover:text-foreground"
                  onClick={() => {
                    trackClientDownload({
                      os: build.os,
                      architecture: build.cpu,
                      href: releasePage,
                      source,
                      retry: true,
                    });
                  }}
                >
                  {t("download.openReleases")}
                </a>
              )}
            </div>
          </div>
        </CredenzaBody>
        <CredenzaFooter>
          <CredenzaClose
            render={<Button variant="secondary">{t("common.close")}</Button>}
          />
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}

function DownloadNextSteps({
  os,
  osLabel,
}: {
  os: ClientDownloadOs;
  osLabel: string;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">{t("download.nextSteps")}</p>
      <ol className="flex flex-col gap-3 text-sm">
        <li className="flex gap-3">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            1
          </span>
          <div className="flex flex-col gap-0.5">
            <Link
              to="/{-$lang}/docs/$"
              params={{ _splat: `start-here/${os}` }}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("download.installOn", { os: osLabel })}
            </Link>
            <span className="text-muted-foreground">
              {t("download.installOn.description")}
            </span>
          </div>
        </li>
        <li className="flex gap-3">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            2
          </span>
          <div className="flex flex-col gap-0.5">
            <Link
              to="/{-$lang}/docs/$"
              params={{ _splat: "start-here/gui-mode" }}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("download.connectYourFirstBot")}
            </Link>
            <span className="text-muted-foreground">
              {t("download.connectYourFirstBot.description")}
            </span>
          </div>
        </li>
      </ol>
    </div>
  );
}
