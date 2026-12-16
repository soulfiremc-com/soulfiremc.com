import { Result } from "effect";

type Browser = {
  readonly navigator: Pick<Navigator, "onLine">;
  readonly sessionStorage: Pick<Storage, "getItem" | "setItem">;
  readonly location: Pick<Location, "reload">;
};

export function recoverPreload(event: Event, browser: Browser, now: number) {
  if (!browser.navigator.onLine) return;
  // Storage may be blocked. Leave the rejection to the router unless we can guard against loops.
  const scheduled = Result.try(() => {
    const key = "vite-preload-reload";
    const last = Number(browser.sessionStorage.getItem(key));
    if (now >= last && now - last <= 10_000) return false;
    browser.sessionStorage.setItem(key, String(now));
    browser.location.reload();
    return true;
  });
  if (Result.isSuccess(scheduled) && scheduled.success) event.preventDefault();
}
