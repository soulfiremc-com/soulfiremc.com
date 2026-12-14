import { blurhashToDataUri } from "@unpic/placeholder";
import { encode } from "blurhash";
import {
  Schema,
  Effect,
  FileSystem,
  Path,
  Array as EffectArray,
  Number as EffectNumber,
  Record as EffectRecord,
} from "effect";
import { Digest } from "effect/crypto";
import sharp from "sharp";
import type { StaticImageManifest } from "../../src/lib/static-images";
import { listFiles } from "./files";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class StaticImageError extends Schema.TaggedError<
  StaticImageError,
  { readonly brand: unique symbol }
>()("StaticImageError", { operation: Schema.String, cause: Schema.Unknown }) {
  override get message() {
    return `${this.operation}: ${this.cause instanceof Error ? this.cause.message : String(this.cause)}`;
  }
}

// Keep encoding bounded even on build machines with many CPU cores.
sharp.concurrency(1);
const widths: EffectArray.NonEmptyReadonlyArray<number> = [
  48, 96, 192, 384, 768, 1280, 1920,
];
const outputName = "_images";
// Part of each variant's content hash. Change it when the encoder settings change.
const hashVersion = new TextEncoder().encode("static-webp-v1-quality85");

export function generateStaticImages({
  publicDirectory,
  metadataFile,
  preserveSources = [],
}: {
  publicDirectory: URL;
  metadataFile: URL;
  preserveSources?: readonly string[];
}) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const digest = yield* Digest.Digest;
    const relative = (from: string, to: string) =>
      path.relative(from, to).replaceAll("\\", "/");
    const directory = yield* path.fromFileUrl(publicDirectory);
    const output = path.join(directory, outputName);
    const files = (yield* operation("list images", listFiles(directory)))
      .filter((file) => {
        const source = relative(directory, file);
        return (
          !source.startsWith(`${outputName}/`) &&
          /\.(png|jpe?g|webp|gif|avif|svg)$/iu.test(source)
        );
      })
      .toSorted();
    yield* operation(
      "create image directory",
      fs.makeDirectory(output, { recursive: true }),
    );
    const generated = new Set<string>();
    const entries = yield* Effect.forEach(
      files,
      (file) =>
        Effect.gen(function* () {
          const source = `/${relative(directory, file)}`;
          const bytes = yield* operation("read image", fs.readFile(file));
          const info = yield* sharpOperation(
            `read image metadata: ${source}`,
            () => sharp(bytes).metadata(),
          );
          const rotated =
            info.orientation !== undefined &&
            info.orientation >= 5 &&
            info.orientation <= 8;
          const width = rotated ? info.height : info.width;
          const height = rotated ? info.width : info.height;
          if (!width || !height) {
            return yield* StaticImageError.make({
              operation: "read image dimensions",
              cause: source,
            });
          }
          const metadata: StaticImageManifest[string] = { width, height };
          if (info.format === "svg" || preserveSources.includes(source))
            return [source, metadata] as const;

          // Animated sources keep every frame in their WebP variants. A
          // placeholder from the first frame would not match the animation.
          const animated = (info.pages ?? 1) > 1;
          const opaque =
            !animated &&
            (yield* sharpOperation(`inspect transparency: ${source}`, () =>
              sharp(bytes).stats(),
            )).isOpaque;
          if (opaque) {
            const placeholder = `generate placeholder: ${source}`;
            const { data, info: pixels } = yield* sharpOperation(
              placeholder,
              () =>
                sharp(bytes)
                  .rotate()
                  .resize(32, 32, { fit: "inside", withoutEnlargement: true })
                  .ensureAlpha()
                  .raw()
                  .toBuffer({ resolveWithObject: true }),
            );
            metadata.background = yield* Effect.try({
              try: () =>
                blurhashToDataUri(
                  encode(
                    new Uint8ClampedArray(data),
                    pixels.width,
                    pixels.height,
                    4,
                    3,
                  ),
                ),
              catch: (cause) =>
                StaticImageError.make({ operation: placeholder, cause }),
            });
          }
          const hash = (yield* digest.digestHex(
            Digest.sha256,
            concatBytes(bytes, hashVersion),
          )).slice(0, 20);
          const sizes = [
            ...new Set([
              ...widths.filter((size) => size < width),
              EffectNumber.min(
                width,
                EffectArray.max(widths, EffectNumber.Order),
              ),
            ]),
          ];
          metadata.variants = yield* Effect.forEach(
            sizes,
            (size) =>
              Effect.gen(function* () {
                const name = `${hash}-${size}.webp`;
                const target = path.join(output, name);
                generated.add(name);
                const exists = yield* fs
                  .exists(target)
                  .pipe(Effect.orElseSucceed(() => false));
                if (!exists) {
                  const buffer = yield* sharpOperation(
                    `resize image: ${source} (${size}px)`,
                    () =>
                      sharp(bytes, { animated })
                        .rotate()
                        .resize({ width: size, withoutEnlargement: true })
                        .webp({ quality: 85, effort: 4 })
                        .toBuffer(),
                  );
                  yield* operation(
                    "write image",
                    fs.writeFile(target, new Uint8Array(buffer)),
                  );
                }
                return { width: size, src: `/${outputName}/${name}` };
              }),
            { concurrency: 2 },
          );
          return [source, metadata] as const;
        }),
      { concurrency: 2 },
    );
    const manifest = EffectRecord.fromEntries(entries);
    const manifestJson = yield* Schema.encodeEffect(
      Schema.fromJsonString(Schema.Unknown, { space: 2 }),
    )(manifest).pipe(
      Effect.mapError((cause) =>
        StaticImageError.make({
          operation: "serialize image manifest",
          cause,
        }),
      ),
    );
    yield* operation(
      "write image metadata",
      path
        .fromFileUrl(metadataFile)
        .pipe(
          Effect.flatMap((file) =>
            fs.writeFileString(file, `${manifestJson}\n`),
          ),
        ),
    );
    const stale = (yield* operation("list images", listFiles(output))).filter(
      (file) => !generated.has(relative(output, file)),
    );
    yield* Effect.forEach(
      stale,
      (file) => operation("remove stale image", fs.remove(file)),
      { concurrency: 4 },
    );
    return { images: entries.length, variants: generated.size };
  });
}

function concatBytes(first: Uint8Array, second: Uint8Array) {
  const bytes = new Uint8Array(first.length + second.length);
  bytes.set(first);
  bytes.set(second, first.length);
  return bytes;
}

/** Runs a sharp step. sharp cannot cancel its native work once it starts. */
function sharpOperation<A>(name: string, work: () => PromiseLike<A>) {
  return Effect.tryPromise({
    try: () => work(),
    catch: (cause) => StaticImageError.make({ operation: name, cause }),
  }).pipe(Effect.uninterruptible);
}

/** Names a file system step in its error. */
function operation<A, E, R>(name: string, effect: Effect.Effect<A, E, R>) {
  return effect.pipe(
    Effect.mapError((cause) =>
      StaticImageError.make({ operation: name, cause }),
    ),
  );
}
