import assert from "node:assert/strict";
import test from "node:test";
import { Effect } from "effect";
import {
  cpuFromArchitectureHints,
  detectDownloadCpuFromHints,
  detectDownloadPlatform,
} from "@/lib/download-platform";
import { failTestPromise, effectTest } from "./effect-test";

await test("phones and tablets do not receive desktop platform recommendations", () => {
  for (const browser of [
    {
      userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36",
      platform: "Linux armv8l",
    },
    {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
      platform: "iPhone",
    },
    {
      userAgent: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)",
      platform: "iPad",
    },
    {
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)",
      platform: "MacIntel",
      maxTouchPoints: 5,
    },
  ]) {
    assert.deepEqual(detectDownloadPlatform(browser), {
      mobile: true,
      os: null,
      cpu: null,
    });
  }
});

await test("desktop recommendations retain OS and architecture detection", () => {
  assert.deepEqual(
    detectDownloadPlatform({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      platform: "Win32",
    }),
    { mobile: false, os: "windows", cpu: "x64" },
  );
  assert.deepEqual(
    detectDownloadPlatform({
      userAgent: "Mozilla/5.0 (X11; Linux aarch64)",
      platform: "Linux aarch64",
    }),
    { mobile: false, os: "linux", cpu: "arm64" },
  );
  assert.deepEqual(
    detectDownloadPlatform({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)",
      platform: "MacIntel",
      maxTouchPoints: 0,
    }),
    { mobile: false, os: "macos", cpu: null },
  );
  assert.deepEqual(detectDownloadPlatform({ userAgent: "unknown" }), {
    mobile: false,
    os: null,
    cpu: null,
  });
});

await test("client hints correct CPUs that the user agent string hides", () => {
  assert.equal(
    cpuFromArchitectureHints({ architecture: "arm", bitness: "64" }),
    "arm64",
  );
  assert.equal(
    cpuFromArchitectureHints({ architecture: "x86", bitness: "64" }),
    "x64",
  );
  assert.equal(
    cpuFromArchitectureHints({ architecture: "x86", bitness: "32" }),
    null,
  );
  assert.equal(cpuFromArchitectureHints({ architecture: "" }), null);
});

/** Detects the CPU from client hints and checks the result. */
const assertCpu = (
  hints: Parameters<typeof detectDownloadCpuFromHints>[0],
  expected: string | null,
) =>
  detectDownloadCpuFromHints(hints).pipe(
    Effect.tap((cpu) =>
      Effect.sync(() => {
        assert.equal(cpu, expected);
      }),
    ),
  );

effectTest(
  "browsers without client hints fall back to user agent detection",
  () =>
    Effect.gen(function* () {
      yield* assertCpu({ userAgent: "Safari" }, null);
      yield* assertCpu(
        {
          userAgent: "Chrome",
          userAgentData: {
            getHighEntropyValues: () => failTestPromise(new Error("blocked")),
          },
        },
        null,
      );
      // Windows on ARM reports "Win64; x64" in the user agent string.
      yield* assertCpu(
        {
          userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
          userAgentData: {
            getHighEntropyValues: () =>
              Promise.resolve({ architecture: "arm", bitness: "64" }),
          },
        },
        "arm64",
      );
    }),
);

await test("Darwin is not Windows and 32-bit ARM is not ARM64", () => {
  assert.deepEqual(
    detectDownloadPlatform({ userAgent: "Darwin", platform: "Darwin" }),
    { mobile: false, os: "macos", cpu: null },
  );
  assert.equal(
    detectDownloadPlatform({
      userAgent: "Linux armv7l",
      platform: "Linux armv7l",
    }).cpu,
    null,
  );
  assert.equal(detectDownloadPlatform({ userAgent: "Linux AMD64" }).cpu, "x64");
});
