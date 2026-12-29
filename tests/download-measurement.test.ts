import assert from "node:assert/strict";
import test from "node:test";
import { clientReleasePage, createClientDownloads } from "@/lib/download-links";
import { getClientDownloadMeasurement } from "@/lib/download-measurement";

void test("installer intent records the selected build without the destination URL", () => {
  const links = createClientDownloads({ version: "2.10.6" });
  assert.deepEqual(
    getClientDownloadMeasurement({
      os: "windows",
      architecture: "arm64",
      href: links.windows.arm64,
      source: "download_page",
    }),
    {
      event: "installer_download_clicked",
      properties: {
        operating_system: "windows",
        architecture: "arm64",
        source: "download_page",
        retry: false,
        release_version: "2.10.6",
      },
    },
  );
  assert.equal(
    getClientDownloadMeasurement({
      os: "macos",
      architecture: "x64",
      href: links.macos.x64,
      source: "download_page",
      retry: true,
    })?.properties.retry,
    true,
  );
  // Homepage clicks stay apart from download page clicks.
  assert.equal(
    getClientDownloadMeasurement({
      os: "windows",
      architecture: "x64",
      href: links.windows.x64,
      source: "home_page",
    })?.properties.source,
    "home_page",
  );
});

void test("store and release-page visits are not counted as installer downloads", () => {
  const links = createClientDownloads(null);
  for (const architecture of ["arm64", "x64"] as const) {
    assert.deepEqual(
      getClientDownloadMeasurement({
        os: "linux",
        architecture,
        href: links.linux[architecture],
        source: "download_page",
      }),
      {
        event: "installer_store_opened",
        properties: {
          operating_system: "linux",
          source: "download_page",
          retry: false,
        },
      },
    );
  }
  assert.equal(
    getClientDownloadMeasurement({
      os: "windows",
      architecture: "x64",
      href: links.windows.x64,
      source: "download_page",
    })?.event,
    "installer_releases_opened",
  );
});

void test("unrecognized destinations cannot generate an installer conversion", () => {
  assert.equal(
    getClientDownloadMeasurement({
      os: "windows",
      architecture: "x64",
      href: "https://example.com/SoulFire.exe",
      source: "download_page",
    }),
    null,
  );
});

void test("a mismatched platform, architecture or version cannot count as a download", () => {
  const links = createClientDownloads({ version: "2.10.9" });
  for (const href of [
    links.macos.arm64,
    links.windows.x64,
    links.windows.arm64.replace("/2.10.9/", "/2.10.8/"),
  ]) {
    assert.equal(
      getClientDownloadMeasurement({
        os: "windows",
        architecture: "arm64",
        href,
        source: "download_page",
      }),
      null,
    );
  }
  assert.equal(
    getClientDownloadMeasurement({
      os: "windows",
      architecture: "x64",
      href: links.linux.x64,
      source: "home_page",
    }),
    null,
  );
});

void test("manual fallback keeps the selected release and never counts as an installer", () => {
  const href = clientReleasePage("2.11.0");
  assert.equal(
    href,
    "https://github.com/soulfiremc-com/SoulFireClient/releases/tag/2.11.0",
  );
  const selection = {
    os: "windows",
    architecture: "x64",
    source: "home_page",
    retry: true,
  } as const;
  assert.equal(
    getClientDownloadMeasurement({ ...selection, href })?.event,
    "installer_releases_opened",
  );
  assert.equal(
    getClientDownloadMeasurement({
      ...selection,
      href: "https://example.com/tag/2.11.0",
    }),
    null,
  );
});
