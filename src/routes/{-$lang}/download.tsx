import { prefetchQuery } from "@/lib/effect-runtime";
import { translate } from "@/lib/messages";
import { TranslatedMessage } from "@/components/translated-message";
import { useT } from "@/lib/i18n-react";
import { isLocale } from "@/lib/i18n";
import { Schema, Effect } from "effect";
import { useHydratedQueryResult } from "@/hooks/use-hydrated-query-result";
import { captureAnalyticsEvent } from "@/lib/integrations/posthog";
import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Check,
  Copy,
  Download,
  PlayCircle,
  Server,
  Smartphone,
  Terminal,
} from "lucide-react";
import { type ReactNode, Suspense } from "react";
import { Image } from "@/components/image";
import {
  ClientDownloadDialog,
  ClientInstallSupport,
  PrimaryDownloadLink,
} from "@/components/client-download";
import { useClientDownloads } from "@/hooks/use-client-downloads";
import { releaseLinkProps } from "@/lib/client-builds";
import { SiteShell } from "@/components/site-shell";
import { CustomTimeAgo } from "@/components/time-ago";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  type createServerDownloads,
  type DownloadLinkMap,
  getClientReleaseNotesUrl,
} from "@/lib/download-links";
import {
  fallbackReleaseData,
  latestReleaseQueryOptions,
} from "@/lib/download-release";
import { getCanonicalLinks, getPageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";

const OS_IDS = ["windows", "macos", "linux"] as const;
const CPU_IDS = ["x64", "arm64"] as const;

// Links like /download?os=macos&cpu=arm64 choose the main button's build.
const downloadSearchSchema = Schema.Struct({
  os: Schema.optional(
    Schema.Literals(OS_IDS).pipe(
      Schema.catchDecoding(() => Effect.succeedNone),
    ),
  ),
  cpu: Schema.optional(
    Schema.Literals(CPU_IDS).pipe(
      Schema.catchDecoding(() => Effect.succeedNone),
    ),
  ),
});

function DownloadHero({
  links,
  release,
}: {
  links: DownloadLinkMap;
  release: ReactNode;
}) {
  const t = useT();
  const search = Route.useSearch();
  const downloads = useClientDownloads({
    links,
    source: "download_page",
    preferred: search,
  });
  const { primary, otherBuilds, start } = downloads;

  return (
    <section className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center">
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <h1 className="text-4xl font-bold tracking-tight sm:text-6xl">
            {t("download.title")}
          </h1>
          <p className="max-w-xl text-lg text-muted-foreground">
            {t("download.description")}
          </p>
        </div>

        {downloads.mobile ? (
          <MobileDownloadNotice />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <PrimaryDownloadLink
                downloads={downloads}
                pendingLabel={t("download.openReleases")}
                pendingIcon={<Download data-icon="inline-start" />}
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "h-auto min-h-14 max-w-full gap-3 px-7 text-center text-base whitespace-normal",
                )}
              />
              <a
                onClick={() => {
                  captureAnalyticsEvent("browser_demo_clicked", {
                    source: "download_page",
                  });
                }}
                href="https://demo.soulfiremc.com"
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ size: "lg", variant: "ghost" }),
                  "h-auto min-h-14 max-w-full gap-2 px-5 text-center text-base whitespace-normal text-muted-foreground",
                )}
              >
                <PlayCircle className="size-5" />
                {t("download.tryTheBrowserDemo")}
              </a>
            </div>
            {primary?.os === "linux" ? (
              <p className="text-sm text-muted-foreground">
                {t("download.linuxOpensFlathub")}
              </p>
            ) : null}
          </div>
        )}

        <div className="flex flex-col gap-2 text-sm text-muted-foreground">
          <ClientInstallSupport downloads={downloads} />
          <div>
            {primary?.os === "linux" ? "GitHub · " : null}
            {release}
          </div>
          {otherBuilds.length > 0 && (
            <p className="flex flex-wrap gap-x-4 gap-y-1">
              <span>{t("download.otherBuilds")}</span>
              {otherBuilds.map((build) => {
                const href = links[build.os][build.cpu];
                return (
                  <a
                    key={`${build.os}-${build.cpu}`}
                    href={href}
                    {...releaseLinkProps(href)}
                    onClick={() => {
                      start(build, href);
                    }}
                    className="font-medium text-foreground underline-offset-4 hover:underline"
                  >
                    {build.label}
                  </a>
                );
              })}
            </p>
          )}
        </div>
      </div>

      {/* A real screen from the browser demo, so the picture matches the app. */}
      <div className="overflow-hidden rounded-2xl border bg-card shadow-2xl shadow-primary/15">
        <Image
          src="/download/soulfire-app.webp"
          alt={t("download.appScreenshot")}
          width={1600}
          height={816}
          sizes="(min-width: 1024px) 55vw, 100vw"
          priority
          className="h-auto w-full"
        />
      </div>

      <ClientDownloadDialog dialog={downloads.dialog} />
    </section>
  );
}

function MobileDownloadNotice() {
  const t = useT();
  const [copied, handleCopy] = useCopyButton(() =>
    navigator.clipboard.writeText(
      `${globalThis.location.origin}${globalThis.location.pathname}`,
    ),
  );
  return (
    <Alert>
      <Smartphone />
      <AlertTitle>{t("download.downloadOnAComputer")}</AlertTitle>
      <AlertDescription>
        <p>{t("download.mobile.description")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            onClick={(event) => {
              captureAnalyticsEvent("mobile_handoff_selected", {
                method: "copy",
              });
              handleCopy(event);
            }}
          >
            {copied ? (
              <Check data-icon="inline-start" />
            ) : (
              <Copy data-icon="inline-start" />
            )}
            {copied ? t("download.pageLinkCopied") : t("download.copyPageLink")}
          </Button>
          <a
            onClick={() => {
              captureAnalyticsEvent("mobile_handoff_selected", {
                method: "demo",
              });
            }}
            href="https://demo.soulfiremc.com"
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ size: "sm", variant: "outline" })}
          >
            <PlayCircle data-icon="inline-start" />
            {t("download.tryTheBrowserDemo")}
          </a>
        </div>
        <span className="sr-only" aria-live="polite">
          {copied ? t("download.pageLinkCopied") : ""}
        </span>
      </AlertDescription>
    </Alert>
  );
}

const SERVER_ICONS: Record<string, ReactNode> = {
  "SoulFire CLI": <Terminal className="size-5" />,
  "SoulFire Dedicated": <Server className="size-5" />,
};

function ServerBuilds({
  downloads,
}: {
  downloads: ReturnType<typeof createServerDownloads>;
}) {
  const t = useT();
  return (
    <section className="flex flex-col gap-4 border-t pt-10">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">{t("download.server.title")}</h2>
        <p className="max-w-xl text-sm text-muted-foreground">
          {t("download.server.description")}
        </p>
      </div>
      <ul className="flex flex-col divide-y">
        {downloads.map((item) => (
          <li
            key={item.name}
            className="flex items-center justify-between gap-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="text-muted-foreground">
                {SERVER_ICONS[item.name] ?? <Server className="size-5" />}
              </span>
              <div className="min-w-0">
                <p className="font-medium">{item.name}</p>
                <p className="text-sm text-muted-foreground">
                  {t(item.description)}
                </p>
              </div>
            </div>
            <a
              href={item.url}
              {...releaseLinkProps(item.url)}
              aria-label={t("download.downloadItem", { name: item.name })}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <Download data-icon="inline-start" />
              {t("download.jar")}
            </a>
          </li>
        ))}
      </ul>
      <Link
        to="/{-$lang}/docs/$"
        params={{ _splat: "start-here/choose-your-setup" }}
        className="self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        {t("download.whichSetupDoINeed")}
      </Link>
    </section>
  );
}

type DownloadPageContentProps = {
  clientDownloads: DownloadLinkMap;
  releaseDate: string | null;
  releaseName: string;
  releasePending: boolean;
  serverDownloads: ReturnType<typeof createServerDownloads>;
};

function ReleaseLine({
  releaseDate,
  releaseName,
  releasePending,
}: Omit<DownloadPageContentProps, "clientDownloads" | "serverDownloads">) {
  const t = useT();
  if (releasePending) {
    return <Skeleton className="inline-block h-4 w-48 align-middle" />;
  }
  const notes = (
    <a
      href={getClientReleaseNotesUrl(releaseName)}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-foreground underline-offset-4 hover:underline"
    >
      {t("download.releaseNotes")}
    </a>
  );
  const version = (
    <span className="font-medium text-foreground">{releaseName}</span>
  );
  if (releaseName === "latest") return notes;
  return releaseDate ? (
    <TranslatedMessage
      text="download.versionReleased"
      values={{
        version,
        time: (
          <Suspense
            fallback={
              <Skeleton className="inline-block h-4 w-20 align-middle" />
            }
          >
            <CustomTimeAgo date={releaseDate} />
          </Suspense>
        ),
        notes,
      }}
    />
  ) : (
    <TranslatedMessage
      text="download.versionOnly"
      values={{ version, notes }}
    />
  );
}

function DownloadPageContent({
  clientDownloads,
  releaseDate,
  releaseName,
  releasePending,
  serverDownloads,
}: DownloadPageContentProps) {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-16 px-6 py-12 sm:py-20">
      <DownloadHero
        links={clientDownloads}
        release={
          <ReleaseLine
            releaseDate={releaseDate}
            releaseName={releaseName}
            releasePending={releasePending}
          />
        }
      />
      <ServerBuilds downloads={serverDownloads} />
    </main>
  );
}

export const Route = createFileRoute("/{-$lang}/download")({
  validateSearch: Schema.toStandardSchemaV1(downloadSearchSchema),
  loader: ({ context }) => {
    void prefetchQuery(() =>
      context.queryClient.query(latestReleaseQueryOptions),
    );
  },
  head: ({ params }) => ({
    meta: getPageMeta({
      locale: isLocale(params.lang) ? params.lang : "en",
      title: translate(
        isLocale(params.lang) ? params.lang : "en",
        "download.title",
      ),
      description: translate(
        isLocale(params.lang) ? params.lang : "en",
        "download.meta.description",
      ),
      path: "/download",
      imageUrl: "/og/site/download/image.webp",
      imageAlt: translate(
        isLocale(params.lang) ? params.lang : "en",
        "download.soulfireDownloadPagePreview",
      ),
    }),
    links: getCanonicalLinks(
      "/download",
      isLocale(params.lang) ? params.lang : "en",
    ),
  }),
  component: DownloadPage,
});

function DownloadPage() {
  const downloadQuery = useHydratedQueryResult(
    useQuery(latestReleaseQueryOptions),
  );
  const data = downloadQuery.data ?? fallbackReleaseData;

  return (
    <SiteShell>
      <DownloadPageContent
        clientDownloads={data.clientDownloads}
        releaseDate={data.releaseDate}
        releaseName={data.releaseName}
        releasePending={downloadQuery.isPending}
        serverDownloads={data.serverDownloads}
      />
    </SiteShell>
  );
}
