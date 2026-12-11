import type { Store } from "./store.js";

export interface ImageSize {
  width: number;
  quality: number;
  /** Such as image/webp. */
  format: string;
}

/** What differs between Cloudflare Workers and other servers. */
export interface Host {
  /** Answers with a built file, as a redirect or the 404 page where there's none. */
  files(request: Request | URL): Promise<Response>;
  /** Resizes an image. Null is for one that can't be, and there's none where the host can't. */
  resize?: (image: ReadableStream, size: ImageSize) => Promise<BodyInit | null>;
  /** Pages that revalidate keeps. Not on workers.dev, where Cloudflare keeps nothing. */
  pages?: {
    get(key: URL): Promise<Response | undefined>;
    put(key: URL, response: Response): Promise<void>;
    delete(key: URL): Promise<unknown>;
  };
  /** What it answered before with this key, or what's made now. */
  keep(
    key: URL,
    make: () => Promise<Response | null>,
    after: Store["after"],
  ): Promise<Response | null>;
}
