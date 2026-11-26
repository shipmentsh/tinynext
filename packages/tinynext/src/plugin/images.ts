import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { normalizePath } from "vite";
import type { Logger, Plugin } from "vite";

import { escapeHtml } from "../document.js";
import type { StaticImageData } from "../image.js";
import { escape } from "./routes.js";
import type { Site } from "./site.js";
import { hash } from "./sources.js";

interface Pattern {
  protocol?: string;
  hostname: string;
  port?: string;
  pathname?: string;
  search?: string;
}

export interface ImageOptions {
  /** The other sites images can be from. */
  remotePatterns?: (Pattern | URL)[];
  deviceSizes?: number[];
  imageSizes?: number[];
  qualities?: number[];
  formats?: ("image/webp" | "image/avif")[];
  unoptimized?: boolean;
  /** A file whose default export makes the URLs, for another service. */
  loaderFile?: string;
  /** "custom" is what Next.js wants beside `loaderFile`. */
  loader?: "default" | "custom";
}

/** What next/image works with. */
export const imageConfig = ({ options: { images = {} } }: Site) => ({
  deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
  imageSizes: [32, 48, 64, 96, 128, 256, 384],
  qualities: [75],
  formats: ["image/webp"],
  unoptimized: false,
  ...images,
  loader: images.loaderFile && path.posix.normalize(images.loaderFile),
  patterns: (images.remotePatterns ?? []).map(toSource),
});

/** Whether images have other sizes than their own, made here. */
export const makesSizes = ({ options: { images } }: Site) =>
  !images?.unoptimized && !images?.loaderFile;

/** A pattern's RegExp: `*` is a part of a name or path, and `**` any number of them. */
function toSource({ protocol, hostname, port, pathname = "/**", search }: Pattern | URL) {
  const glob = (text: string, part: string, parts: string) =>
    text
      .split(/(\*+)/)
      .map((one, i) => (i % 2 ? (one === "*" ? part : parts) : escape(one)))
      .join("");
  return [
    `^${protocol ? escape(protocol.replace(/:$/, "")) : "https?"}://`,
    glob(hostname, "[^.:@/?#]+", "[^:@/?#]*"),
    port === undefined ? "(?::\\d+)?" : port && `:${port}`,
    glob(pathname, "[^/?#]+", "[^?#]*"),
    search === undefined ? "(?:\\?[^#]*)?" : escape(search),
    "(?:#.*)?$",
  ].join("");
}

/** Imported as what next/image needs to know of it. */
export const IMPORTED = /\.(png|jpe?g|webp|avif|gif|svg|ico)$/;
const PHOTO = /\.(png|jpe?g|webp|avif)$/;

const loadSharp = async () => (await import("sharp")).default;

async function measure(file: string, blurs: boolean): Promise<Omit<StaticImageData, "src">> {
  const bytes = fs.readFileSync(file);
  if (file.endsWith(".ico")) return { width: bytes[6] || 256, height: bytes[7] || 256 };
  const sharp = await loadSharp();
  const { autoOrient } = await sharp(bytes).metadata();
  if (!blurs || !PHOTO.test(file)) return autoOrient;
  const small = await sharp(bytes).autoOrient().resize(8).webp({ quality: 70 }).toBuffer();
  return { ...autoOrient, blurDataURL: `data:image/webp;base64,${small.toString("base64")}` };
}

/** Imports of images: their paths, their sizes, and a blurred one where pages use it. */
export function images(site: Site): Plugin {
  let publicDir = "";
  const measured = new Map<string, ReturnType<typeof measure>>();
  return {
    name: "tinynext:images",
    enforce: "pre",
    sharedDuringBuild: true,
    configResolved(config) {
      ({ publicDir } = config);
    },
    load: {
      filter: { id: IMPORTED },
      async handler(id) {
        const own = path.join(publicDir, id);
        const file = publicDir && !fs.existsSync(id) ? own : id;
        if (id.startsWith("\0") || !fs.existsSync(file)) return;
        // Code outside the project isn't looked through.
        const blurs = site.sources().blurs || site.rel(file).startsWith("../");
        const key = `${file}:${fs.statSync(file).mtimeMs}:${blurs}`;
        let size = measured.get(key);
        if (!size) measured.set(key, (size = measure(file, blurs)));
        const fields = JSON.stringify(await size).slice(1);
        return `import src from ${JSON.stringify(`${id}?url&no-inline`)};\nexport default { src, ${fields};`;
      },
    },
  };
}

interface Making {
  site: Site;
  /** Where the site's files are, such as an image in public/. */
  outDir: string;
  assetsDir: string;
  cacheDir: string;
  logger: Logger;
}

const TIMEOUT = 30000;
const ASKED =
  /\/_next\/image\?url=([^&"'\s\\]+)(&amp;|&|\\u0026)w=(\d+)(?:&amp;|&|\\u0026)q=(\d+)/g;

/** Makes the images that texts ask for, and every size of some files, and gives what texts then say. */
export async function makeImages(texts: string[], every: Set<string>, making: Making) {
  const { site, outDir, assetsDir, cacheDir, logger } = making;
  const { formats, qualities, deviceSizes, imageSizes } = imageConfig(site);
  const extension = formats[0]!.split("/")[1] as "webp" | "avif";
  const cache = path.join(cacheDir, "tinynext/images");
  const assets = path.join(outDir, assetsDir);
  const named = new RegExp(
    `/${assetsDir}/([^"'\\s,\\\\]+?)\\.(\\d+)(?:\\.(\\d+))?\\.${extension}\\b`,
    "g",
  );
  /** Built images, as their names start. */
  const stems = new Map(
    fs.existsSync(assets)
      ? fs
          .readdirSync(assets, { recursive: true })
          .map((file) => normalizePath(String(file)))
          .filter((file) => IMPORTED.test(file))
          .map((file) => [file.replace(IMPORTED, ""), `/${assetsDir}/${file}`])
      : [],
  );

  /** An image and its width. Null is for what isn't there, or can't be resized. */
  const read = memo(async (src: string) => {
    const file = path.join(outDir, decode(src.split(/[?#]/)[0]!));
    const bytes: Uint8Array | null = /^https?:/.test(src)
      ? await fetch(src, { signal: AbortSignal.timeout(TIMEOUT) })
          .then((response) => (response.ok ? response.bytes() : null))
          .catch(() => null)
      : fs.existsSync(file)
        ? fs.readFileSync(file)
        : null;
    const sharp = await loadSharp();
    const metadata =
      bytes &&
      (await sharp(bytes)
        .metadata()
        .catch(() => null));
    if (!metadata) {
      logger.warn(`  ${src} can't be read, so it isn't resized.`);
      return null;
    }
    const { format, pages = 1, autoOrient } = metadata;
    if (format === "svg" || pages > 1) return null;
    return { bytes, width: autoOrient.width, hash: hash(bytes) };
  });

  /** Writes a size of an image, with this in front of its name, and says where it is. */
  const write = memo(async (key: string) => {
    const [src, stem, size, quality] = JSON.parse(key) as [string, string | null, number, number];
    const image = await read(src);
    if (!image) return null;
    const width = stem === null ? Math.min(size, image.width) : size;
    const suffix = `.${width}${quality === 75 ? "" : `.${quality}`}.${extension}`;
    const name =
      (stem ??
        `${path.posix.parse(src.split(/[?#]/)[0]!).name.replace(/[^\w-]/g, "_")}-${image.hash}`) +
      suffix;
    const made = path.join(cache, image.hash + suffix);
    if (!fs.existsSync(made)) {
      const sharp = await loadSharp();
      const bytes = await sharp(image.bytes)
        .autoOrient()
        .resize({ width, withoutEnlargement: true })
        [extension]({ quality: extension === "avif" ? Math.max(1, quality - 20) : quality })
        .toBuffer();
      fs.mkdirSync(cache, { recursive: true });
      // One that's half written isn't taken for it.
      fs.writeFileSync(`${made}.${process.pid}`, bytes);
      fs.renameSync(`${made}.${process.pid}`, made);
    }
    fs.mkdirSync(path.dirname(path.join(assets, name)), { recursive: true });
    fs.copyFileSync(made, path.join(assets, name));
    return `/${assetsDir}/${name}`;
  });

  const keyOf = (src: string, stem: string | null, width: number, quality: number) =>
    JSON.stringify([src, stem, width, quality]);
  const keys = new Set<string>();
  for (const text of texts) {
    for (const [, url, , width, quality] of text.matchAll(ASKED))
      keys.add(keyOf(decode(url!), null, Number(width), Number(quality)));
    for (const [, name, width, quality = 75] of text.matchAll(named)) {
      const stem = decode(name!);
      const src = stems.get(stem);
      if (src) keys.add(keyOf(src, stem, Number(width), Number(quality)));
    }
  }
  for (const [stem, src] of stems) {
    const image = every.has(src) && (await read(src));
    if (!image) continue;
    for (const size of [...imageSizes, ...deviceSizes])
      for (const quality of qualities)
        keys.add(keyOf(src, stem, Math.min(size, image.width), quality));
  }
  const paths = new Map<string, string | null>();
  await inParallel([...keys], os.availableParallelism(), async (key) => {
    paths.set(key, await write(key));
  });
  const same = new RegExp(`(/${assetsDir}/\\S+) (\\d+[wx])(?:, \\1 \\d+[wx])+`, "g");
  return (text: string) => {
    const made = text.replace(
      ASKED,
      (_, url: string, and: string, width: string, quality: string) => {
        const src = decode(url);
        const original = src.replaceAll(",", "%2C").replaceAll(" ", "%20");
        return (
          paths.get(keyOf(src, null, Number(width), Number(quality))) ??
          (and === "&amp;" ? escapeHtml(original) : original)
        );
      },
    );
    // An image has no more widths than its own.
    return made.replace(same, "$1 $2");
  };
}

function decode(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function memo<T>(make: (key: string) => Promise<T>) {
  const made = new Map<string, Promise<T>>();
  return (key: string) => {
    let one = made.get(key);
    if (!one) made.set(key, (one = make(key)));
    return one;
  };
}

/** Does something with each, so many at a time. */
export async function inParallel<T>(all: T[], count: number, work: (one: T) => Promise<void>) {
  const queue = all.values();
  const next = async () => {
    for (const one of queue) await work(one);
  };
  await Promise.all(Array.from({ length: count }, next));
}
