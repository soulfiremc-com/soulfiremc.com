import { ImageZoom } from "fumadocs-ui/components/image-zoom";
import type { ComponentProps } from "react";
import type { ContentImageSource } from "@/components/content-image";
import { Image } from "@/components/image";

/** MDX renders this in place of `<img>`, so it takes the same props. */
type MdxImageProps = Omit<ComponentProps<"img">, "src"> & {
  src?: ContentImageSource | undefined;
};

export function MdxImage({
  src,
  width,
  height,
  sizes,
  ...props
}: MdxImageProps) {
  const source =
    typeof src === "object" && "default" in src ? src.default : src;
  const url = typeof source === "object" ? source.src : source;
  if (!url) return null;

  return (
    <ImageZoom src={url} {...(sizes === undefined ? {} : { sizes })} {...props}>
      <Image
        {...props}
        src={url}
        width={
          width
            ? Number(width)
            : typeof source === "object"
              ? source.width
              : undefined
        }
        height={
          height
            ? Number(height)
            : typeof source === "object"
              ? source.height
              : undefined
        }
        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 70vw, 900px"
      />
    </ImageZoom>
  );
}
