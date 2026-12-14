import type { AvatarConfig } from "@better-auth-ui/core";
import { Effect, Schema } from "effect";
import { websiteRuntime } from "@/lib/atom-runtime";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class ImageOperationError extends Schema.TaggedError<
  ImageOperationError,
  { readonly brand: unique symbol }
>()("ImageOperationError", {
  cause: Schema.Unknown,
}) {}

function imageStep<A>(run: () => PromiseLike<A>) {
  return Effect.tryPromise({
    try: run,
    catch: (cause) => ImageOperationError.make({ cause }),
  });
}

function logImageFailure(error: ImageOperationError) {
  return Effect.logError("[Better Auth UI] Image operation failed", error.cause);
}

export type ImageUploadInput = {
  file: File;
  config: Partial<AvatarConfig>;
  /** Stores the image inline when the config has no `upload`. */
  encode: (file: File) => Promise<string>;
  onUploaded: (image: string) => void;
  onFailed: () => void;
};

/** Resizes the image, then uploads it or encodes it inline. */
export const prepareImage = Effect.fn("prepareImage")(function* ({
  file,
  config,
  encode,
}: Pick<ImageUploadInput, "file" | "config" | "encode">) {
  const { resize, upload } = config;
  const resized =
    (resize
      ? yield* imageStep(() => resize(file, config.size, config.extension))
      : undefined) || file;
  const uploaded = upload ? yield* imageStep(() => upload(resized)) : undefined;
  return uploaded || (yield* imageStep(() => encode(resized)));
});

/**
 * Prepares a picked avatar or logo. A failure is logged and reported through
 * `onFailed`. Avatar and logo pickers share it, so runs do not cancel each
 * other.
 */
export const uploadImageAtom = websiteRuntime.fn(
  (input: ImageUploadInput) =>
    prepareImage(input).pipe(
      Effect.matchEffect({
        onFailure: (error) =>
          logImageFailure(error).pipe(Effect.andThen(Effect.sync(input.onFailed))),
        onSuccess: (image) => Effect.sync(() => input.onUploaded(image)),
      }),
    ),
  { concurrent: true },
);

export type ImageDeleteInput = {
  url: string;
  remove: ((url: string) => Promise<void>) | undefined;
  onDeleted: () => void;
  onFailed: () => void;
  onSettled: () => void;
};

/** Deletes a stored avatar or logo after the account stopped using it. */
export const deleteImageAtom = websiteRuntime.fn(
  (input: ImageDeleteInput) => {
    const { remove } = input;
    return (remove ? imageStep(() => remove(input.url)) : Effect.void).pipe(
      Effect.matchEffect({
        onFailure: (error) =>
          logImageFailure(error).pipe(Effect.andThen(Effect.sync(input.onFailed))),
        onSuccess: () => Effect.sync(input.onDeleted),
      }),
      Effect.ensuring(Effect.sync(input.onSettled)),
    );
  },
  { concurrent: true },
);
