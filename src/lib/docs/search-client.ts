import { create } from "zbsearch";

/** Prefer the guide named by the query over short headings on other pages. */
function matchesPage(document: object, term: string) {
  if (!("url" in document) || typeof document.url !== "string") return false;
  const path = document.url.split("#", 1)[0] ?? "";
  return path.slice(path.lastIndexOf("/") + 1).toLowerCase() === term;
}

export function createDocsSearchIndex() {
  return create({
    schema: { content: "string", url: "string" },
    plugins: [
      {
        name: "docs-ranking",
        beforeSearch(_index, params) {
          if (params.mode !== undefined && params.mode !== "fulltext") return;
          const term = params.term
            ?.trim()
            .toLowerCase()
            .replaceAll(/\s+/gu, "-");
          if (!term) return;
          params.sortBy = (a, b) =>
            Number(matchesPage(b[2], term)) - Number(matchesPage(a[2], term)) ||
            b[1] - a[1];
        },
      },
    ],
  });
}
