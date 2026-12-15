import { runWebsiteEffect, routeRequest } from "@/lib/effect-runtime";
import { Effect } from "effect";

const docsContentPathAttribute = "data-docs-content-path";

type ContentPreloader = (path: string) => Promise<unknown> | undefined;

let preloadContent: ContentPreloader | undefined;

export function setDocsContentPreloader(preloader: ContentPreloader) {
  preloadContent = preloader;
}

/**
 * Loads the MDX chunk of the server-rendered docs page before React hydrates.
 * Without it, the page content suspends during hydration. Any early update
 * then makes React discard the server HTML and render the content again.
 */
export function preloadDocsContentForHydration(
  root: ParentNode = document,
): Promise<void> {
  const path = root
    .querySelector(`[${docsContentPathAttribute}]`)
    ?.getAttribute(docsContentPathAttribute);
  const preloader = preloadContent;
  if (!path || !preloader) return Promise.resolve();

  // React loads the content again while rendering and reports the failure.
  return runWebsiteEffect(
    routeRequest(() => Promise.resolve(preloader(path))).pipe(Effect.ignore),
  );
}
