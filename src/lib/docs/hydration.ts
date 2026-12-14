const docsContentPathAttribute = "data-docs-content-path";

type ContentPreloader = (path: string) => Promise<unknown> | undefined;

let preloadContent: ContentPreloader | undefined;

const ignore = () => undefined;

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
  try {
    return Promise.resolve(preloader(path)).then(ignore).catch(ignore);
  } catch {
    return Promise.resolve();
  }
}
