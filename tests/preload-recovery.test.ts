import { expect, test } from "bun:test";
import { recoverPreload } from "../src/preload-recovery";

test("only cancel a failed import when reloading, once per tab in ten seconds", () => {
  const values = new Map<string, string>();
  let reloads = 0;
  const browser = {
    navigator: { onLine: false },
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    },
    location: {
      reload: () => {
        reloads += 1;
      },
    },
  };
  function attempt(now: number) {
    const event = new Event("vite:preloadError", { cancelable: true });
    recoverPreload(event, browser, now);
    return event.defaultPrevented;
  }
  expect(attempt(20_000)).toBe(false);
  browser.navigator.onLine = true;
  expect(attempt(20_000)).toBe(true);
  expect(attempt(21_000)).toBe(false);
  expect(attempt(31_000)).toBe(true);
  Object.defineProperty(browser, "sessionStorage", { value: undefined });
  expect(attempt(42_000)).toBe(false);
  expect(reloads).toBe(2);
});
