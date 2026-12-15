/** A page returned by the server must have a matching module in the client build. */
export function requireMdxPage<T extends { body: unknown }>(
  page: T | null | undefined,
  kind: "blog post" | "docs page",
  path: string,
): T {
  // oxlint-disable-next-line effect-native/no-throw -- A missing MDX module must reach the React render error boundary.
  if (!page) throw new Error(`Unknown ${kind}: ${path}`);
  return page;
}
