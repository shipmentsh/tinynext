import { env } from "cloudflare:workers";

import type { Host, ImageSize } from "./host.js";

/** Cloudflare's static assets, Images and cache. */
export const host: Host = {
  files: (request) => env.ASSETS.fetch(request),
  get resize() {
    const { IMAGES } = env;
    if (!IMAGES) return undefined;
    return async (image: ReadableStream, { width, format, quality }: ImageSize) => {
      const made = await IMAGES.input(image).transform({ width }).output({ format, quality });
      return made.response().body;
    };
  },
  // In each data center, as Cloudflare's cache is.
  pages: {
    get: (key) => cache().match(key),
    put: (key, response) => cache().put(key, response),
    delete: (key) => cache().delete(key),
  },
  async keep(key, make, after) {
    const kept = await cache().match(key);
    if (kept) return kept;
    const made = await make();
    if (made) after.push(() => cache().put(key, made.clone()));
    return made;
  },
};

const cache = () => (caches as unknown as { default: Cache }).default;
