import { Effect } from "effect";

const docsContentPathAttribute = "data-docs-content-path";

let preloadContent: ((path: string) => Effect.Effect<void>) | undefined;

export function setDocsContentPreloader<E>(
  preloader: (path: string) => Effect.Effect<void, E>,
) {
  // React loads the content again while rendering and reports the failure.
  preloadContent = (path) =>
    preloader(path).pipe(
      Effect.catch(() => Effect.logDebug("Content preload failed")),
    );
}

/**
 * Loads the MDX chunk of the server-rendered docs page before React hydrates.
 * Without it, the page content suspends during hydration. Any early update
 * then makes React discard the server HTML and render the content again.
 */
export function preloadDocsContentForHydration(root: ParentNode = document) {
  const path = root
    .querySelector(`[${docsContentPathAttribute}]`)
    ?.getAttribute(docsContentPathAttribute);
  const preloader = preloadContent;
  if (!path || !preloader) return Effect.void;

  return preloader(path);
}
