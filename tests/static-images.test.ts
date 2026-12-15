import { scriptLayer } from "../scripts/lib/run-main";
import assert from "node:assert/strict";
import { test } from "node:test";
import { effectTest } from "./effect-test";
import { defined } from "./support/defined";
import {
  Effect,
  FileSystem,
  Path,
  Schema,
  Record as EffectRecord,
} from "effect";
import sharp from "sharp";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { generateStaticImages } from "../scripts/lib/static-images";
import {
  createStaticImageTransformer,
  getStaticImage,
  getStaticImageWidths,
  type StaticImageManifest,
} from "../src/lib/static-images";
import { Image } from "../src/components/image";
import imageMetadata from "../src/lib/image-metadata.json" with { type: "json" };

const decodeManifest = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        width: Schema.Finite,
        height: Schema.Finite,
        background: Schema.optional(Schema.String),
        variants: Schema.Struct({
          width: Schema.Finite,
          src: Schema.String,
        }).pipe(Schema.Array, Schema.mutable, Schema.optional),
      }),
    ),
  ),
);

effectTest(
  "generate static variants, keep animation frames, reserve oriented dimensions, and preserve special images",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const join = path.join;
      const directory = yield* fs.makeTempDirectoryScoped({
        prefix: "static-images-",
      });
      const publicDirectory = join(directory, "public");
      const metadataFile = join(directory, "images.json");
      const readMetadata = fs.readFileString(metadataFile);
      const readManifest = readMetadata.pipe(Effect.flatMap(decodeManifest));
      const listVariants = fs.readDirectory(join(publicDirectory, "_images"));
      yield* fs.makeDirectory(publicDirectory);
      const opaque = yield* Effect.promise(() =>
        sharp({
          create: {
            width: 120,
            height: 80,
            channels: 3,
            background: "#286db8",
          },
        })
          .png()
          .toBuffer(),
      );
      const transparent = yield* Effect.promise(() =>
        sharp({
          create: {
            width: 64,
            height: 32,
            channels: 4,
            background: { r: 20, g: 60, b: 90, alpha: 0.5 },
          },
        })
          .png()
          .toBuffer(),
      );
      const rotated = yield* Effect.promise(() =>
        sharp(opaque).jpeg().withMetadata({ orientation: 6 }).toBuffer(),
      );
      const frames = Buffer.concat([
        Buffer.alloc(8 * 8 * 3, 0),
        Buffer.alloc(8 * 8 * 3, 255),
      ]);
      const animated = yield* Effect.promise(() =>
        sharp(frames, {
          raw: { width: 8, height: 16, channels: 3, pageHeight: 8 },
        })
          .webp({ loop: 0, delay: [100, 100] })
          .toBuffer(),
      );
      assert.equal(
        (yield* Effect.promise(() => sharp(animated).metadata())).pages,
        2,
      );
      yield* Effect.all(
        [
          fs.writeFile(join(publicDirectory, "photo sample.png"), opaque),
          fs.writeFile(join(publicDirectory, "transparent.png"), transparent),
          fs.writeFile(join(publicDirectory, "rotated.jpg"), rotated),
          fs.writeFile(join(publicDirectory, "skin.png"), opaque),
          fs.writeFile(join(publicDirectory, "animated.webp"), animated),
          fs.writeFileString(
            join(publicDirectory, "vector.svg"),
            '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"/>',
          ),
        ],
        { concurrency: "unbounded" },
      );
      const publicUrl = yield* path.toFileUrl(`${publicDirectory}/`);
      const metadataUrl = yield* path.toFileUrl(metadataFile);
      const run = generateStaticImages({
        publicDirectory: publicUrl,
        metadataFile: metadataUrl,
        preserveSources: ["/skin.png"],
      });
      yield* run;
      const manifest: StaticImageManifest = yield* readManifest;
      const photo = defined(manifest["/photo sample.png"]);
      assert.match(photo.background ?? "", /^data:image\/bmp;base64,/u);
      assert.equal(defined(manifest["/transparent.png"]).background, undefined);
      const alphaVariant = defined(manifest["/transparent.png"]).variants?.[0];
      assert.ok(alphaVariant);
      assert.equal(
        (yield* Effect.promise(() =>
          sharp(join(publicDirectory, alphaVariant.src)).stats(),
        )).isOpaque,
        false,
      );
      assert.deepEqual(
        [
          defined(manifest["/rotated.jpg"]).width,
          defined(manifest["/rotated.jpg"]).height,
        ],
        [80, 120],
      );
      for (const src of ["/vector.svg", "/skin.png"]) {
        assert.equal(defined(manifest[src]).variants, undefined, src);
        assert.equal(defined(manifest[src]).background, undefined, src);
      }
      const animation = defined(manifest["/animated.webp"]);
      assert.equal(animation.background, undefined);
      assert.deepEqual([animation.width, animation.height], [8, 8]);
      const animationVariant = defined(animation.variants?.[0]);
      assert.equal(
        (yield* Effect.promise(() =>
          sharp(join(publicDirectory, animationVariant.src)).metadata(),
        )).pages,
        2,
      );
      for (const metadata of EffectRecord.values(manifest)) {
        for (const variant of metadata.variants ?? []) {
          const actual = yield* Effect.promise(() =>
            sharp(join(publicDirectory, variant.src)).metadata(),
          );
          assert.equal(actual.width, variant.width);
          assert.ok(variant.width <= metadata.width);
          assert.ok(
            Math.abs(
              actual.height / variant.width - metadata.height / metadata.width,
            ) <=
              1 / variant.width,
          );
        }
      }
      const transform = createStaticImageTransformer(manifest);
      const selectedWidths = getStaticImageWidths(photo, [32, 48, 64, 2000]);
      assert.deepEqual(selectedWidths, [48, 96, 120]);
      for (const width of selectedWidths) {
        const actual = yield* Effect.promise(() =>
          sharp(
            join(publicDirectory, transform("/photo sample.png", { width })),
          ).metadata(),
        );
        assert.equal(actual.width, width);
      }
      const firstManifest = yield* readMetadata;
      yield* fs.writeFile(
        join(publicDirectory, "_images", "obsolete.webp"),
        opaque,
      );
      yield* run;
      const rebuiltManifest = yield* readMetadata;
      assert.equal(rebuiltManifest, firstManifest);
      const pruned = yield* listVariants;
      assert.ok(!pruned.includes("obsolete.webp"));
      yield* fs.writeFile(
        join(publicDirectory, "photo sample.png"),
        transparent,
      );
      yield* run;
      const changed: StaticImageManifest = yield* readManifest;
      assert.notEqual(
        defined(defined(changed["/photo sample.png"]).variants?.[0]).src,
        defined(photo.variants?.[0]).src,
      );
      const replaced = yield* listVariants;
      assert.ok(
        !replaced.includes(
          defined(defined(defined(photo.variants)[0]).src.split("/").pop()),
        ),
      );
      for (const src of [
        "https://example.com/photo.png",
        "//example.com/photo.png",
        "blob:local-photo",
        "/missing.png",
        "/photo sample.png?version=1",
      ]) {
        assert.equal(getStaticImage(manifest, src), undefined);
        assert.equal(transform(src, { width: 48 }), src);
      }
    }),
  { layer: scriptLayer },
);

void test("render static placeholders and responsive URLs while preserving remote and opt-out sources", () => {
  const images: StaticImageManifest = imageMetadata;
  const entry = EffectRecord.toEntries(images).find(
    ([, image]) => image.background && image.variants?.length,
  );
  assert.ok(entry, "an opaque static asset has generated metadata");
  const [src, image] = entry;
  const html = renderToStaticMarkup(
    createElement(Image, { src, alt: "Static sample", width: 96 }),
  );
  assert.match(html, /srcSet="\/_images\//u);
  assert.match(html, /background-image:url\(/u);
  assert.match(html, /aspect-ratio:/u);
  assert.ok(!html.includes("/cdn-cgi/image/"));
  for (const [source, extra] of [
    [src, { unoptimized: true }],
    [src, { className: "[image-rendering:pixelated]" }],
    ["https://example.com/avatar.png", {}],
  ] as const) {
    const markup = renderToStaticMarkup(
      createElement(Image, {
        src: source,
        alt: "Original",
        width: 48,
        height: 48,
        ...extra,
      }),
    );
    assert.ok(markup.includes(`src="${source}"`));
    assert.ok(!markup.includes("srcSet="));
    assert.ok(!markup.includes("background-image:"));
  }
  assert.ok(image.width > 0);
});

test("an empty variant list keeps the original image", () => {
  const image = { width: 100, height: 100, variants: [] };
  const transform = createStaticImageTransformer({ "/raw.png": image });
  assert.deepEqual(getStaticImageWidths(image, [32]), []);
  assert.equal(transform("/raw.png", { width: 32 }), "/raw.png");
});
