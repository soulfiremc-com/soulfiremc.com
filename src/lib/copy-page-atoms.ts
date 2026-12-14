import { Effect, Schema, Stream } from "effect";
import { FetchHttpClient } from "effect/http";
import { AsyncResult, Atom } from "effect/reactivity";
import { websiteRuntime } from "@/lib/atom-runtime";

const cache = new Map<string, string>();

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class CopyPageError extends Schema.TaggedError<
  CopyPageError,
  { readonly brand: unique symbol }
>()("CopyPageError", {
  cause: Schema.Unknown,
}) {}

const copyPage = Effect.fn("copyPage")(function* (markdownUrl: string) {
  const cached = cache.get(markdownUrl);
  if (cached) {
    yield* Effect.tryPromise({
      try: () => navigator.clipboard.writeText(cached),
      catch: (cause) => CopyPageError.make({ cause }),
    });
    return;
  }

  const fetch = yield* FetchHttpClient.Fetch;
  yield* Effect.tryPromise({
    try: (signal) => {
      // The clipboard takes the pending text as a promise.
      const content = fetch(markdownUrl, { signal }).then((response) =>
        response.text().then((text) => {
          if (!response.ok) {
            throw new Error(
              `Failed to fetch ${markdownUrl}: ${response.status}`,
            );
          }
          cache.set(markdownUrl, text);
          return text;
        }),
      );
      // Older browsers reject a pending ClipboardItem value.
      const writeFetchedText = () =>
        content.then((text) => navigator.clipboard.writeText(text));
      try {
        // Safari only keeps the user gesture when the clipboard write starts
        // before the fetch finishes.
        return navigator.clipboard
          .write([new ClipboardItem({ "text/plain": content })])
          .catch(writeFetchedText);
      } catch {
        return writeFetchedText();
      }
    },
    catch: (cause) => CopyPageError.make({ cause }),
  });
});

/**
 * Copies the Markdown of one docs page. The atom belongs to the button, so
 * leaving the page cancels a copy that has not finished.
 */
export const copyPageAtom = Atom.family((markdownUrl: string) =>
  websiteRuntime.fn(() => copyPage(markdownUrl)),
);

export type CopyPageStatus = "idle" | "copied" | "failed";

/** How long the button says the copy worked or failed. */
const STATUS_DURATION = "1500 millis";

/**
 * The feedback after the last copy. It returns to `idle` after a short time,
 * and a new copy restarts that timer.
 */
export const copyPageStatusAtom = Atom.family((markdownUrl: string) =>
  Atom.make((get) => {
    const result = get(copyPageAtom(markdownUrl));
    const idle: CopyPageStatus = "idle";
    if (result._tag === "Initial" || result.waiting) return Stream.make(idle);
    const status: CopyPageStatus = AsyncResult.isSuccess(result)
      ? "copied"
      : "failed";
    return Stream.make(status).pipe(
      Stream.concat(
        Stream.fromEffect(Effect.sleep(STATUS_DURATION).pipe(Effect.as(idle))),
      ),
    );
  }),
);
