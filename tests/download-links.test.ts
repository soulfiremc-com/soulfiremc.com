import assert from "node:assert/strict";
import test from "node:test";
import {
  needsWindowsArmJavaHelp,
  resolveClientBuilds,
  CLIENT_BUILDS,
} from "@/lib/client-builds";
import {
  type ClientReleaseManifest,
  createClientDownloads,
  createServerDownloads,
  getClientReleaseNotesUrl,
  isReleaseAssetUrl,
} from "@/lib/download-links";

test("createClientDownloads builds desktop installer URLs and keeps Linux on Flathub", () => {
  const manifest = {
    version: "2.8.6",
    pub_date: "2026-04-14T19:49:44.763Z",
  } satisfies ClientReleaseManifest;

  const downloads = createClientDownloads(manifest);

  assert.equal(
    downloads.windows.x64,
    "https://github.com/soulfiremc-com/SoulFireClient/releases/download/2.8.6/SoulFire-2.8.6-x64.exe",
  );
  assert.equal(
    downloads.windows.arm64,
    "https://github.com/soulfiremc-com/SoulFireClient/releases/download/2.8.6/SoulFire-2.8.6-arm64.exe",
  );
  assert.equal(
    downloads.macos.x64,
    "https://github.com/soulfiremc-com/SoulFireClient/releases/download/2.8.6/SoulFire-2.8.6-x64.dmg",
  );
  assert.equal(
    downloads.macos.arm64,
    "https://github.com/soulfiremc-com/SoulFireClient/releases/download/2.8.6/SoulFire-2.8.6-arm64.dmg",
  );
  assert.equal(
    downloads.linux.x64,
    "https://flathub.org/apps/com.soulfiremc.soulfire",
  );
  assert.equal(
    downloads.linux.arm64,
    "https://flathub.org/apps/com.soulfiremc.soulfire",
  );
});

test("getClientReleaseNotesUrl links the release tag or falls back to the latest release", () => {
  assert.equal(
    getClientReleaseNotesUrl(" 2.10.7 "),
    "https://github.com/soulfiremc-com/SoulFireClient/releases/tag/2.10.7",
  );
  assert.equal(
    getClientReleaseNotesUrl("latest"),
    "https://github.com/soulfiremc-com/SoulFireClient/releases/latest",
  );
  assert.equal(
    getClientReleaseNotesUrl(undefined),
    "https://github.com/soulfiremc-com/SoulFireClient/releases/latest",
  );
});

test("createServerDownloads links versioned jars or the release page when the version is unknown", () => {
  assert.deepEqual(
    createServerDownloads("2.10.8").map((item) => item.url),
    [
      "https://github.com/soulfiremc-com/SoulFire/releases/download/2.10.8/SoulFireCLI-2.10.8.jar",
      "https://github.com/soulfiremc-com/SoulFire/releases/download/2.10.8/SoulFireDedicated-2.10.8.jar",
    ],
  );
  for (const version of [
    "latest",
    " ",
    "2.10.8/download",
    "<html>unavailable</html>",
  ]) {
    assert.deepEqual(
      createServerDownloads(version).map((item) => item.url),
      [
        "https://github.com/soulfiremc-com/SoulFire/releases/latest",
        "https://github.com/soulfiremc-com/SoulFire/releases/latest",
      ],
    );
  }
});

test("isReleaseAssetUrl only marks versioned release files as direct downloads", () => {
  const client = createClientDownloads({ version: "2.10.8" });
  const fallback = createClientDownloads(null);
  const servers = createServerDownloads("2.10.8");
  assert.equal(isReleaseAssetUrl(client.windows.arm64), true);
  assert.equal(isReleaseAssetUrl(client.macos.x64), true);
  for (const item of servers) assert.equal(isReleaseAssetUrl(item.url), true);

  // Release and store pages must open in a new tab instead of replacing the page.
  assert.equal(isReleaseAssetUrl(fallback.windows.x64), false);
  assert.equal(isReleaseAssetUrl(fallback.linux.x64), false);
  for (const item of createServerDownloads("latest"))
    assert.equal(isReleaseAssetUrl(item.url), false);
});

test("an unresolved client version cannot generate a file link", () => {
  for (const version of [
    "latest",
    "2.10.0?release=1",
    "unknown",
    "2.10.8/file",
  ]) {
    assert.deepEqual(
      createClientDownloads({ version }),
      createClientDownloads(null),
    );
    assert.equal(
      getClientReleaseNotesUrl(version),
      getClientReleaseNotesUrl(undefined),
    );
  }
});

test("an unknown platform and a failed lookup do not advertise release lists as installers", () => {
  const offline = createClientDownloads(null);
  for (const primary of [...CLIENT_BUILDS, null]) {
    const choices = resolveClientBuilds(primary, offline);
    assert.equal(choices.primaryResolved, primary?.os === "linux");
    assert.equal(choices.primaryVersion, undefined);
    assert.deepEqual(
      choices.otherBuilds.map((b) => b.os),
      primary?.os === "linux" ? [] : ["linux"],
    );
  }
});
test("each build shows its own version and only the other installers", () => {
  const links = createClientDownloads({ version: "2.10.9" });
  const unknown = resolveClientBuilds(null, links);
  assert.equal(unknown.primaryResolved, false);
  assert.equal(unknown.otherBuilds.length, 5);
  for (const build of CLIENT_BUILDS) {
    const choice = resolveClientBuilds({ ...build }, links);
    assert.equal(choice.primaryResolved, true);
    assert.equal(
      choice.primaryVersion,
      build.os === "linux" ? undefined : "2.10.9",
    );
    assert.deepEqual(
      choice.otherBuilds,
      CLIENT_BUILDS.filter((b) => b !== build),
    );
  }
});

test("only the Windows ARM64 installer affected by the missing Java build shows a warning", () => {
  for (const build of CLIENT_BUILDS) {
    const affected = build.os === "windows" && build.cpu === "arm64";
    assert.equal(needsWindowsArmJavaHelp(build, "2.10.9"), affected);
    assert.equal(needsWindowsArmJavaHelp(build, "2.11.0"), false);
    assert.equal(needsWindowsArmJavaHelp(build, undefined), false);
  }
  assert.equal(needsWindowsArmJavaHelp(null, "2.10.9"), false);
});
