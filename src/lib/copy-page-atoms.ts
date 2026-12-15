import { createControlledPromise } from "@tanstack/react-router";
import { Cause, Effect, Exit, Schema, Stream } from "effect";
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

const failure = (cause: unknown) => CopyPageError.make({ cause });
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

  // Safari needs the write during the user gesture. Give it a promise
  // immediately and tie the pending fetch to this atom's lifetime.
  const content = createControlledPromise<string>();
  const load = Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      try: (signal) => fetch(markdownUrl, { signal }),
      catch: failure,
    });
    const text = yield* Effect.tryPromise({
      try: () => response.text(),
      catch: failure,
    });
    if (!response.ok)
      return yield* failure(
        new Error(`Failed to fetch ${markdownUrl}: ${response.status}`),
      );
    cache.set(markdownUrl, text);
    return text;
  });
  yield* load.pipe(
    Effect.onExit((exit) =>
      Effect.sync(() => {
        if (Exit.isSuccess(exit)) content.resolve(exit.value);
        else content.reject(exit.cause.pipe(Cause.squash, failure));
      }),
    ),
    Effect.forkChild,
  );
  yield* Effect.tryPromise({
    try: () =>
      navigator.clipboard.write([new ClipboardItem({ "text/plain": content })]),
    catch: failure,
  }).pipe(
    Effect.catch(() =>
      Effect.gen(function* () {
        // Older browsers reject a pending ClipboardItem value.
        const text = yield* Effect.tryPromise({
          try: () => content,
          catch: failure,
        });
        yield* Effect.tryPromise({
          try: () => navigator.clipboard.writeText(text),
          catch: failure,
        });
      }),
    ),
  );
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
