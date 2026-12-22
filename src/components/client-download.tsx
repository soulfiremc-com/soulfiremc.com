import { SiGithub } from "@icons-pack/react-simple-icons";
import { Link } from "@tanstack/react-router";
import { Coffee, Heart } from "lucide-react";
import type { ReactNode } from "react";
import { Image } from "@/components/image";
import { TranslatedMessage } from "@/components/translated-message";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { OS_ICONS, OS_LABELS, releaseLinkProps } from "@/lib/client-builds";
import type { ClientDownloadOs } from "@/lib/download-links";
import { CLIENT_RELEASES_URL, isReleaseAssetUrl } from "@/lib/download-links";
import { useT } from "@/lib/i18n-react";
import { kofiUrl } from "@/lib/support-links";
import { cn } from "@/lib/utils";

/** A link that starts the download even before hydration finishes. */
export function PrimaryDownloadLink({
  downloads: { primary, primaryHref, start },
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
      {primary ? (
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
      {primary
        ? t("download.downloadFor", { os: OS_LABELS[primary.os] })
        : pendingLabel}
    </a>
  );
}

/** The thank-you dialog after a download starts. Render it once per page. */
export function ClientDownloadDialog({
  dialog: { started, source, open, onOpenChange },
}: {
  dialog: ClientDownloads["dialog"];
}) {
  const t = useT();
  if (!started) return null;
  const { build, href } = started;
  const osLabel = OS_LABELS[build.os];
  return (
    <Credenza open={open} onOpenChange={onOpenChange}>
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle className="flex items-center gap-2">
            <Heart className="size-5 text-destructive" />
            {t("download.thankYouForDownloading")}
          </CredenzaTitle>
          <CredenzaDescription>
            {isReleaseAssetUrl(href) ? (
              <TranslatedMessage
                text="download.yourDownloadShouldStartShortlyIfItDoesnT"
                values={{
                  retry: (
                    <a
                      href={href}
                      onClick={() => {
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
          {isReleaseAssetUrl(href) && (
            <a
              href={CLIENT_RELEASES_URL}
              {...releaseLinkProps(CLIENT_RELEASES_URL)}
              className={buttonVariants({ variant: "outline" })}
              onClick={() => {
                trackClientDownload({
                  os: build.os,
                  architecture: build.cpu,
                  href: CLIENT_RELEASES_URL,
                  source,
                  retry: true,
                });
              }}
            >
              {t("download.otherBuilds")} · GitHub
            </a>
          )}
          <DownloadNextSteps os={build.os} osLabel={osLabel} />
          <p className="mt-6 text-sm text-muted-foreground">
            {t("download.soulfireIsFreeOpenSourceAndCommunityDrivenIf")}
          </p>
          <div className="mt-4 flex flex-col gap-3">
            <a
              href={kofiUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: "outline" }), "w-full")}
            >
              <Coffee data-icon="inline-start" />
              {t("download.buyMeACoffeeOnKoFi")}
            </a>
            <a
              href={import.meta.env.VITE_GITHUB_LINK}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: "outline" }), "w-full")}
            >
              <SiGithub data-icon="inline-start" />
              {t("download.starOnGithub")}
            </a>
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
