import { Record as EffectRecord } from "effect";

export type StaticImageMetadata = {
  width: number;
  height: number;
  background?: string | undefined;
  variants?: { width: number; src: string }[] | undefined;
};

export type StaticImageManifest = Record<string, StaticImageMetadata>;

function selectVariant(
  variants: NonNullable<StaticImageMetadata["variants"]>,
  width: number,
) {
  const variant =
    variants.find((candidate) => candidate.width >= width) ?? variants.at(-1);
  // oxlint-disable-next-line effect-native/no-throw -- Rendering requires at least one generated image variant.
  if (!variant) throw new Error("A static image needs at least one variant");
  return variant;
}

export function getStaticImageWidths(
  image: StaticImageMetadata,
  requested?: number[],
) {
  const variants = image.variants;
  if (!variants?.length) return [];
  return [
    ...new Set(
      (requested ?? variants.map((variant) => variant.width)).map(
        (width) => selectVariant(variants, width).width,
      ),
    ),
  ];
}

export function getStaticImage(manifest: StaticImageManifest, src: string) {
  if (
    !src.startsWith("/") ||
    src.startsWith("//") ||
    !EffectRecord.has(manifest, src)
  ) {
    return undefined;
  }
  return manifest[src];
}

export function createStaticImageTransformer(manifest: StaticImageManifest) {
  return (src: string | URL, operations: { width?: number }) => {
    const source = src.toString();
    const image = getStaticImage(manifest, source);
    if (!image?.variants?.length) return source;
    const width = operations.width ?? image.width;
    return selectVariant(image.variants, width).src;
  };
}
