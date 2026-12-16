import { DateTime, Option } from "effect";
import type { InferPageType } from "fumadocs-core/source";
import { pickRelatedPosts } from "@/lib/blog-related";
import { blogSource } from "@/lib/source";

type BlogPage = InferPageType<typeof blogSource>;

function normalizeDate(value: string | Date | undefined) {
  if (!value) {
    return undefined;
  }

  return value instanceof Date ? value.toISOString() : value;
}

export function getReadingTime(structuredData?: {
  contents?: { content: string }[];
}) {
  const text =
    structuredData?.contents?.map((item) => item.content).join(" ") ?? "";
  const words = text.split(/\s+/u).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

function postTime(page: BlogPage) {
  return page.data.date
    ? DateTime.make(page.data.date).pipe(
        Option.map(DateTime.toEpochMillis),
        Option.getOrElse(() => 0),
      )
    : 0;
}

export function getSortedBlogPages() {
  return blogSource
    .getPages()
    .toSorted((left, right) => postTime(right) - postTime(left));
}

export function getBlogPostSummary(page: BlogPage) {
  const slug =
    // oxlint-disable-next-line unicorn/prefer-array-find -- this takes the last path segment; findLast needs the ES2023 lib
    page.slugs[0] ?? page.url.split("/").filter(Boolean).at(-1) ?? "";

  return {
    author: page.data.author,
    date: normalizeDate(page.data.date),
    description: page.data.description,
    path: page.path,
    readingTime: getReadingTime(page.data.structuredData),
    slug,
    structuredData: page.data.structuredData,
    tags: page.data.tags ?? [],
    title: page.data.title,
    url: page.url,
    cover: page.data.cover,
  };
}

export function getAllBlogPostSummaries() {
  return getSortedBlogPages().map((page) => getBlogPostSummary(page));
}

export function getBlogPostData(slug: string) {
  const page = blogSource.getPage([slug]);
  if (!page) {
    return undefined;
  }

  const post = getBlogPostSummary(page);
  const relatedPosts = pickRelatedPosts(post, getAllBlogPostSummaries());

  return {
    path: page.path,
    post,
    relatedPosts,
  };
}
