import { translate } from "@/lib/messages";
import { TranslatedMessage } from "@/components/translated-message";
import { useT } from "@/lib/i18n-react";
import { isLocale } from "@/lib/i18n";
import { Schema, Effect } from "effect";
import { useHydratedQueryResult } from "@/hooks/use-hydrated-query-result";
import { SiGithub } from "@icons-pack/react-simple-icons";
import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import { noop, queryOptions, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import {
  Check,
  Coffee,
  Copy,
  Download,
  Heart,
  PlayCircle,
  Server,
  Smartphone,
  Terminal,
} from "lucide-react";
import { type ReactNode, Suspense, useEffect, useState } from "react";
import { Image } from "@/components/image";
import { SiteShell } from "@/components/site-shell";
import { CustomTimeAgo } from "@/components/time-ago";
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
import { Skeleton } from "@/components/ui/skeleton";
import { trackClientDownload } from "@/lib/analytics";
import {
  detectDownloadCpuFromHints,
  detectDownloadPlatform,
} from "@/lib/download-platform";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  type ClientDownloadArch,
  type ClientDownloadOs,
  createClientDownloads,
  createServerDownloads,
  CLIENT_RELEASES_URL,
  type DownloadLinkMap,
  getClientReleaseNotesUrl,
  isReleaseAssetUrl,
} from "@/lib/download-links";
import { getClientReleaseManifest, getServerVersion } from "@/lib/releases";
import { getCanonicalLinks, getPageMeta } from "@/lib/seo";
import { kofiUrl } from "@/lib/support-links";
import { cn } from "@/lib/utils";

const OS_LABELS = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
} as const satisfies Record<ClientDownloadOs, string>;

const OS_ICONS = {
  windows: "/platform/windows.png",
  macos: "/platform/macos.png",
  linux: "/platform/linux.png",
} as const satisfies Record<ClientDownloadOs, string>;

// The usual CPU for each system when the browser does not report one.
const PREFERRED_CPU = {
  windows: "x64",
  macos: "arm64",
  linux: "x64",
} as const satisfies Record<ClientDownloadOs, ClientDownloadArch>;

type ClientBuild = {
  os: ClientDownloadOs;
  cpu: ClientDownloadArch;
  label: string;
};

// Flathub serves every CPU, so Linux has one entry.
const CLIENT_BUILDS: ClientBuild[] = [
  { os: "windows", cpu: "x64", label: "Windows (x64)" },
  { os: "windows", cpu: "arm64", label: "Windows (ARM64)" },
  { os: "macos", cpu: "arm64", label: "macOS (Apple Silicon)" },
  { os: "macos", cpu: "x64", label: "macOS (Intel)" },
  { os: "linux", cpu: "x64", label: "Linux (Flathub)" },
];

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

function releaseLinkProps(href: string) {
  // Without a resolved version the link is a release page, not a file.
  return isReleaseAssetUrl(href)
    ? { download: "" }
    : { target: "_blank", rel: "noopener noreferrer" };
}

type Platform =
  | { status: "pending" }
  | { status: "mobile" }
  | { status: "desktop"; os: ClientDownloadOs; cpu: ClientDownloadArch };

/**
 * The build for the main button. The page is prerendered, so the platform is
 * known only after hydration. Search parameters override detection.
 */
function useDownloadPlatform(): Platform {
  const search = Route.useSearch();
  const [platform, setPlatform] = useState<Platform>({ status: "pending" });

  useEffect(() => {
    let cancelled = false;
    const detected = detectDownloadPlatform(globalThis.navigator);
    // Phones cannot run the installers. A link with ?os= still shows one.
    const mobile = detected.mobile && !search.os;
    const hintedCpu = mobile
      ? Promise.resolve(null)
      : detectDownloadCpuFromHints(globalThis.navigator);
    void hintedCpu.then((cpu) => {
      if (cancelled) return;
      if (mobile) {
        setPlatform({ status: "mobile" });
        return;
      }
      const os = search.os ?? detected.os ?? "windows";
      // This computer's CPU only applies to its own operating system.
      const detectedCpu = os === detected.os ? (cpu ?? detected.cpu) : null;
      setPlatform({
        status: "desktop",
        os,
        cpu: search.cpu ?? detectedCpu ?? PREFERRED_CPU[os],
      });
    });
    return () => {
      cancelled = true;
    };
  }, [search.os, search.cpu]);

  return platform;
}

type StartedDownload = { build: ClientBuild; href: string };

function DownloadHero({
  links,
  release,
}: {
  links: DownloadLinkMap;
  release: ReactNode;
}) {
  const t = useT();
  const platform = useDownloadPlatform();
  const [started, setStarted] = useState<StartedDownload | null>(null);
  const [thanksOpen, setThanksOpen] = useState(false);

  const start = (build: ClientBuild, href: string) => {
    trackClientDownload({ os: build.os, architecture: build.cpu, href });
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
  const otherBuilds = CLIENT_BUILDS.filter((build) => build !== primary);

  return (
    <section className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center">
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <h1 className="text-4xl font-bold tracking-tight sm:text-6xl">
            {t("download.title")}
          </h1>
          <p className="max-w-xl text-lg text-muted-foreground">
            {t("download.description")}
          </p>
        </div>

        {platform.status === "mobile" ? (
          <MobileDownloadNotice />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              {/* A real link starts the download even before hydration finishes. */}
              <a
                href={primaryHref}
                {...releaseLinkProps(primaryHref)}
                onClick={() => {
                  // Before detection settles, the link opens the release page.
                  if (primary) start(primary, primaryHref);
                }}
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "h-14 gap-3 px-7 text-base",
                )}
              >
                {primary ? (
                  <Image
                    src={OS_ICONS[primary.os]}
                    alt=""
                    width={24}
                    height={24}
                    className="size-6"
                  />
                ) : (
                  <Download className="size-5" />
                )}
                {primary
                  ? t("download.downloadFor", { os: OS_LABELS[primary.os] })
                  : t("download.title")}
              </a>
              <a
                href="https://demo.soulfiremc.com"
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ size: "lg", variant: "ghost" }),
                  "h-14 gap-2 px-5 text-base text-muted-foreground",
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
          <div>{release}</div>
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
        </div>
      </div>

      {/* A real screen from the browser demo, so the picture matches the app. */}
      <div className="overflow-hidden rounded-xl border bg-card shadow-2xl shadow-black/40">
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

      {started ? (
        <ThankYouDialog
          started={started}
          open={thanksOpen}
          onOpenChange={setThanksOpen}
        />
      ) : null}
    </section>
  );
}

function ThankYouDialog({
  started: { build, href },
  open,
  onOpenChange,
}: {
  started: StartedDownload;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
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
          <Button type="button" size="sm" onClick={handleCopy}>
            {copied ? (
              <Check data-icon="inline-start" />
            ) : (
              <Copy data-icon="inline-start" />
            )}
            {copied ? t("download.pageLinkCopied") : t("download.copyPageLink")}
          </Button>
          <a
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
    <main className="mx-auto flex w-full max-w-(--fd-layout-width) flex-col gap-16 px-4 py-16 sm:py-24">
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

const downloadPageLoader = createServerFn({ method: "GET" }).handler(
  async () => {
    const [clientManifest, serverVersionFile] = await Promise.all([
      getClientReleaseManifest().catch(() => null),
      getServerVersion().catch(() => undefined),
    ]);
    const serverVersion =
      serverVersionFile ?? clientManifest?.version.trim() ?? "latest";
    const clientVersion = clientManifest?.version.trim() ?? "latest";

    return {
      clientDownloads: createClientDownloads(clientManifest),
      releaseDate: clientManifest?.pub_date?.trim() || null,
      releaseName: clientVersion,
      serverDownloads: createServerDownloads(serverVersion),
    };
  },
);

const downloadPageQueryOptions = queryOptions({
  queryKey: ["download", "latest-release"],
  queryFn: () => downloadPageLoader(),
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
});

const fallbackDownloadData = {
  clientDownloads: createClientDownloads(null),
  releaseDate: null,
  releaseName: "latest",
  serverDownloads: createServerDownloads("latest"),
};

export const Route = createFileRoute("/{-$lang}/download")({
  validateSearch: Schema.toStandardSchemaV1(downloadSearchSchema),
  loader: ({ context }) => {
    void context.queryClient.query(downloadPageQueryOptions).catch(noop);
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
    useQuery(downloadPageQueryOptions),
  );
  const data = downloadQuery.data ?? fallbackDownloadData;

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
