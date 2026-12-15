import { Array as Arr, Record as EffectRecord } from "effect";

type StaticImageVariant = { width: number; src: string };

export type StaticImageMetadata = {
  width: number;
  height: number;
  background?: string | undefined;
  variants?: StaticImageVariant[] | undefined;
};

export type StaticImageManifest = Record<string, StaticImageMetadata>;

function selectVariant(
  variants: Arr.NonEmptyArray<StaticImageVariant>,
  width: number,
) {
  return (
    variants.find((candidate) => candidate.width >= width) ??
    Arr.lastNonEmpty(variants)
  );
}

export function getStaticImageWidths(
  image: StaticImageMetadata,
  requested?: number[],
) {
  const variants = image.variants;
  if (!variants || !Arr.isArrayNonEmpty(variants)) return [];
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
    if (!image?.variants || !Arr.isArrayNonEmpty(image.variants)) return source;
    const width = operations.width ?? image.width;
    return selectVariant(image.variants, width).src;
  };
}
