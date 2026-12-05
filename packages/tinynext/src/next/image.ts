import { h } from "preact";
import type { ImgHTMLAttributes, ReactElement } from "react";
import { loader, unoptimized } from "virtual:tinynext/images";

import { preload } from "../client/hints.js";
import { toImg } from "../image.js";
import type { ImageProps } from "../image.js";
import { isAllowed } from "../server/image.js";

export type {
  ImageLoader,
  ImageLoaderProps,
  ImageProps,
  StaticImageData,
  StaticImport,
} from "../image.js";

function make(props: ImageProps) {
  const { src, width, height, fill, placeholder } = props;
  if (!src) throw new Error("<Image> needs a src.");
  const made = toImg(props);
  const problem = (why: string) => new Error(`<Image src="${made.src}"> ${why}`);
  if (typeof src === "string" && !fill && !(width && height))
    throw problem("needs a width and height, or fill.");
  if (placeholder === "blur" && !made.isBlurred) throw problem("needs a blurDataURL.");
  if (
    /^(https?:)?\/\//.test(made.src) &&
    !(props.loader ?? loader) &&
    !(props.unoptimized ?? unoptimized) &&
    !isAllowed(made.src)
  )
    throw problem("is of a site that isn't in images.remotePatterns.");
  return made;
}

export function getImageProps(props: ImageProps) {
  return { props: make(props).img as ImgHTMLAttributes<HTMLImageElement> };
}

export default function Image(props: ImageProps) {
  const { img, early, isBlurred } = make(props);
  if (early)
    preload(img.srcSet ? undefined : img.src, {
      as: "image",
      imageSrcSet: img.srcSet,
      imageSizes: img.sizes,
      crossOrigin: img.crossOrigin as string | undefined,
      fetchPriority: img.fetchPriority,
    });
  // Preact leaves out attributes that start with "on".
  return h("img", {
    ...img,
    ...(isBlurred && { ONLOAD: "this.style.backgroundImage=''" }),
  } as object) as ReactElement;
}
