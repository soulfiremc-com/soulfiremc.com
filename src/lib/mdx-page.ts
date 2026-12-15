import { useAtomSuspense } from "@effect/atom-react";
import { TaggedError as TaggedFailure } from "effect/Schema";
import { Effect, Result, Schema } from "effect";
import { Atom, AsyncResult } from "effect/reactivity";
import { routeRequest } from "./effect-runtime";

class UnknownMdxPage extends TaggedFailure<
  UnknownMdxPage,
  { readonly brand: unique symbol }
>()("UnknownMdxPage", { message: Schema.String }) {}

/** A page returned by the server must have a matching module in the client build. */
export function mdxCollection<T extends { preload: () => unknown }>(
  kind: "blog post" | "docs page",
  lookup: (path: string) => T | null | undefined,
) {
  function resolve(path: string) {
    return Result.fromNullishOr(lookup(path), () =>
      UnknownMdxPage.make({ message: `Unknown ${kind}: ${path}` }),
    );
  }

  // Hydration can skip the loader. Read the synchronous lookup without
  // starting an asynchronous Effect or suspending on an already loaded page.
  const pages = Atom.family((path: string) =>
    Atom.make(() => {
      const found = resolve(path);
      return Result.isSuccess(found)
        ? AsyncResult.success(found.success)
        : AsyncResult.fail(found.failure);
    }),
  );

  return {
    preload: Effect.fn("mdx.preload")(function* (path: string) {
      const page = yield* Effect.fromResult(resolve(path));
      yield* routeRequest(() => Promise.resolve(page.preload()));
    }),
    usePage(path: string) {
      return useAtomSuspense(pages(path)).value;
    },
  };
}
