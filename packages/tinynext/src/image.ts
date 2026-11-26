import type { CSSProperties, ImgHTMLAttributes, Ref } from "react";
import {
  assets,
  deviceSizes,
  extension,
  imageSizes,
  loader as own,
  qualities,
  strings,
  unoptimized as none,
} from "virtual:tinynext/images";

export interface StaticImageData {
  src: string;
  width: number;
  height: number;
  blurDataURL?: string;
}
export type StaticImport = StaticImageData | { default: StaticImageData };
export interface ImageLoaderProps {
  src: string;
  width: number;
  quality?: number;
}
export type ImageLoader = (props: ImageLoaderProps) => string;

type Img = ImgHTMLAttributes<HTMLImageElement>;
type Size = number | `${number}`;

export interface ImageProps extends Omit<
  Img,
  "src" | "srcSet" | "alt" | "width" | "height" | "loading"
> {
  src: string | StaticImport;
  alt: string;
  width?: Size;
  height?: Size;
  /** Takes the space of its parent, which needs a position. */
  fill?: boolean;
  loader?: ImageLoader;
  quality?: Size;
  /** Whether it's fetched before the styles and scripts. */
  preload?: boolean;
  /** The same, ahead of other images. */
  priority?: boolean;
  loading?: "lazy" | "eager";
  placeholder?: "blur" | "empty" | `data:image/${string}`;
  blurDataURL?: string;
  unoptimized?: boolean;
  /** The src the element has, for search engines that already know it. */
  overrideSrc?: string;
  ref?: Ref<HTMLImageElement>;
}

const sizesOf = [...imageSizes, ...deviceSizes].sort((a, b) => a - b);

const toNumber = (size: Size | undefined) => (size === undefined ? undefined : Number(size));

/** A file the build makes, where its name says which. It's on request for the rest. */
const built: ImageLoader = ({ src, width, quality }) =>
  (!strings || src.startsWith(assets)
    ? src.replace(/\.\w+$/, `.${width}${quality === 75 ? "" : `.${quality}`}.${extension}`)
    : `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=${quality}`
  ).replaceAll("'", "%27");

/** The widths a browser chooses from, and whether it does by its screen's or the image's. */
function widthsOf(width: number | undefined, sizes: string | undefined) {
  if (sizes) {
    const shares = [...sizes.matchAll(/(?:^|\s)(1?\d?\d)vw/g)].map(([, share]) => Number(share));
    const least = shares.length ? (deviceSizes[0]! * Math.min(...shares)) / 100 : 0;
    return { widths: sizesOf.filter((one) => one >= least), by: "w" };
  }
  if (!width) return { widths: deviceSizes, by: "w" };
  const near = (wanted: number) => sizesOf.find((one) => one >= wanted) ?? sizesOf.at(-1)!;
  return { widths: [near(width), near(width * 2)], by: "x" };
}

/** An image's attributes, from its props. */
export function toImg({
  src: given,
  width,
  height,
  fill,
  loader = own ?? built,
  quality = 75,
  preload,
  priority,
  loading,
  placeholder,
  blurDataURL,
  unoptimized,
  overrideSrc,
  sizes,
  style,
  ...rest
}: ImageProps) {
  const image = typeof given === "string" ? undefined : "default" in given ? given.default : given;
  const src = image?.src ?? (given as string);
  let w = toNumber(width);
  let h = toNumber(height);
  if (image && !fill) {
    const { width: full, height: tall } = image;
    if (w) h ??= Math.round((tall * w) / full);
    else if (h) w = Math.round((full * h) / tall);
    else [w, h] = [full, tall];
  }
  const isOriginal =
    unoptimized ||
    /^(data|blob):/.test(src) ||
    (loader === built &&
      (none || /\.(svg|gif)(\?|$)/.test(src) || (!strings && !src.startsWith(assets))));
  const q = Number(quality);
  const near = qualities.reduce((a, b) => (Math.abs(b - q) < Math.abs(a - q) ? b : a));
  const at = (size: number) => loader({ src, width: size, quality: loader === built ? near : q });
  const { widths, by } = widthsOf(fill ? undefined : w, sizes);
  const most = loader === built ? (image?.width ?? Infinity) : Infinity;
  const all = [...new Set(widths.map((size) => Math.min(size, most)))];
  const blur = placeholder === "blur" ? (blurDataURL ?? image?.blurDataURL) : placeholder;
  const isBlurred = !!blur && blur !== "empty";
  const { objectFit, objectPosition } = style ?? {};
  const css: CSSProperties = {
    ...(fill && { position: "absolute", width: "100%", height: "100%", inset: 0 }),
    ...(isBlurred && {
      backgroundImage: `url("${blur}")`,
      backgroundSize: (objectFit as string | undefined) ?? "cover",
      backgroundPosition: (objectPosition as string | undefined) ?? "50% 50%",
      backgroundRepeat: "no-repeat",
    }),
    ...style,
  };
  const early = preload || priority;
  const img = {
    decoding: "async",
    ...(!early && { loading: loading ?? "lazy" }),
    ...(priority && { fetchPriority: "high" }),
    ...rest,
    ...(!fill && { width: w, height: h }),
    ...(Object.keys(css).length && { style: css }),
    ...(!isOriginal &&
      all.length > 1 && {
        ...(by === "w" && { sizes: sizes ?? "100vw" }),
        srcSet: all
          .map((size, i) => `${at(size)} ${by === "w" ? `${size}w` : `${i + 1}x`}`)
          .join(", "),
      }),
    src: overrideSrc ?? (isOriginal ? src : at(all.at(-1)!)),
  } as Img & { src: string };
  return { img, src, early, isBlurred };
}
