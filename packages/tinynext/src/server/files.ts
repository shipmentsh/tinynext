import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

import type { App } from "./app.js";
import type { Host, ImageSize } from "./host.js";
import { parseHeaders, parseRedirects, redirectTo } from "./rules.js";
import type { HeaderRule, RedirectRule } from "./rules.js";

const TYPES: Record<string, string> = {
  aac: "audio/aac",
  avif: "image/avif",
  css: "text/css; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  gif: "image/gif",
  html: "text/html; charset=utf-8",
  ico: "image/x-icon",
  ics: "text/calendar; charset=utf-8",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  js: "text/javascript; charset=utf-8",
  json: "application/json",
  m4a: "audio/mp4",
  map: "application/json",
  md: "text/markdown; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  ogg: "audio/ogg",
  otf: "font/otf",
  pdf: "application/pdf",
  png: "image/png",
  svg: "image/svg+xml",
  ttf: "font/ttf",
  txt: "text/plain; charset=utf-8",
  vtt: "text/vtt; charset=utf-8",
  wasm: "application/wasm",
  wav: "audio/wav",
  webm: "video/webm",
  webmanifest: "application/manifest+json",
  webp: "image/webp",
  woff: "font/woff",
  woff2: "font/woff2",
  xml: "application/xml",
  zip: "application/zip",
};

interface File {
  at: string;
  size: number;
  type: string;
  etag?: Promise<string>;
}

interface Built {
  /** The site's files, by their paths. Only these are ever read, whatever is asked for. */
  files: Map<string, File>;
  redirects: RedirectRule[];
  headers: HeaderRule[];
}

let built: Built = { files: new Map(), redirects: [], headers: [] };

/** Reads which files there are. None is fine too, where something else serves them. */
export function open(dir: string) {
  const files = new Map<string, File>();
  const entries = fs.existsSync(dir)
    ? fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    : [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const at = path.join(entry.parentPath, entry.name);
    const name = "/" + path.relative(dir, at).split(path.sep).join("/");
    const type = TYPES[path.extname(name).slice(1).toLowerCase()] ?? "application/octet-stream";
    files.set(name, { at, size: fs.statSync(at).size, type });
  }
  const take = (name: string) => {
    const file = files.get(name);
    files.delete(name);
    return file ? fs.readFileSync(file.at, "utf8") : "";
  };
  built = {
    redirects: parseRedirects(take("/_redirects")),
    headers: parseHeaders(take("/_headers")),
    files,
  };
}

/** The file at a path: itself, or a page without its extension. */
function find(pathname: string) {
  let at: string;
  try {
    at = decodeURIComponent(pathname);
  } catch {
    return;
  }
  const { files } = built;
  if (at.endsWith("/")) return at === "/" ? files.get("/index.html") : undefined;
  return files.get(at) ?? files.get(`${at}.html`) ?? files.get(`${at}/index.html`);
}

/** From what's in it: the time of a file can be the same in every build. */
const etagOf = (file: File) =>
  (file.etag ??= (async () => {
    const hash = crypto.createHash("sha256");
    await pipeline(fs.createReadStream(file.at), hash);
    return `"${hash.digest("hex").slice(0, 32)}"`;
  })());

/** The part of a file that's asked for, as video players do. Null is for one it doesn't have. */
function rangeOf(request: Request, etag: string, size: number) {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "") ?? [];
  const only = request.headers.get("if-range");
  if (!(from || to) || (only && only !== etag)) return undefined;
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start > end ? null : { start, end };
}

async function answer(file: File, request: Request, pathname: string, status = 200) {
  const etag = await etagOf(file);
  const headers = new Headers({
    "content-type": file.type,
    "cache-control": "public, max-age=0, must-revalidate",
    etag,
  });
  for (const rule of built.headers) if (rule.from.test(pathname)) rule.apply(headers);
  const known = request.headers.get("if-none-match")?.split(",");
  if (status === 200 && known?.some((one) => one.trim().replace(/^W\//, "") === etag))
    return new Response(null, { status: 304, headers });
  const range = status === 200 ? rangeOf(request, etag, file.size) : undefined;
  if (range === null)
    return new Response(null, {
      status: 416,
      headers: { "content-range": `bytes */${file.size}` },
    });
  const { start, end } = range ?? { start: 0, end: file.size - 1 };
  if (status === 200) headers.set("accept-ranges", "bytes");
  if (range) headers.set("content-range", `bytes ${start}-${end}/${file.size}`);
  headers.set("content-length", String(end - start + 1));
  const body =
    request.method === "HEAD" || !file.size
      ? null
      : (Readable.toWeb(fs.createReadStream(file.at, { start, end })) as ReadableStream);
  return new Response(body, { status: range ? 206 : status, headers });
}

/** Answers with a built file, as Cloudflare does: by the rules of _redirects and _headers, and with the 404 page where there's none. */
async function files(asked: Request | URL): Promise<Response> {
  const request = asked instanceof Request ? asked : new Request(asked);
  const url = new URL(request.url);
  // With 200, it's another file at this path, unless there is one.
  const rule = built.redirects.find(
    ({ from, status }) => from.test(url.pathname) && !(status === 200 && find(url.pathname)),
  );
  const to = rule && redirectTo(rule, url);
  if (rule && rule.status !== 200)
    return new Response(null, { status: rule.status, headers: { location: to! } });
  const pathname = to ? new URL(to, url).pathname : url.pathname;
  const file = find(pathname);
  if (!file) {
    const short = pathname.replace(/\/+$/, "");
    if (short !== pathname && find(short)) return moved(short, url);
    const missing = built.files.get("/404.html");
    if (missing) return answer(missing, request, pathname, 404);
    return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  }
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  if (!to && pathname.endsWith(".html"))
    return moved(pathname.replace(/(\/index)?\.html$/, "") || "/", url);
  return answer(file, request, pathname);
}

const moved = (to: string, { search }: URL) =>
  new Response(null, { status: 307, headers: { location: to.replace(/^\/+/, "/") + search } });

const MAX_IMAGE = 50 * 1024 * 1024;

async function resize(image: ReadableStream, { width, quality, format }: ImageSize) {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of image as unknown as AsyncIterable<Uint8Array>) {
    size += part.byteLength;
    if (size > MAX_IMAGE) return null;
    parts.push(part);
  }
  const { default: sharp } = await import("sharp");
  const bytes = Buffer.concat(parts);
  const { format: from, pages = 1 } = await sharp(bytes).metadata();
  if (from === "svg" || pages > 1) return null;
  const type = format === "image/avif" ? "avif" : "webp";
  const made = await sharp(bytes)
    .autoOrient()
    .resize({ width, withoutEnlargement: true })
    [type]({ quality: type === "avif" ? Math.max(1, quality - 20) : quality })
    .toBuffer();
  return new Uint8Array(made);
}

interface Kept {
  bytes: ArrayBuffer;
  headers: Headers;
}

const MAX_KEPT = 64 * 1024 * 1024;
const kept = new Map<string, Promise<Kept | null>>();
/** The sizes of those that are made, the oldest first. */
const sizes = new Map<string, number>();

/** Makes each once, however many ask for it at the same time, and forgets those not asked for in a while. */
async function keep(url: URL, make: () => Promise<Response | null>) {
  const key = url.href;
  let one = kept.get(key);
  if (!one) {
    one = make().then(
      async (made) => made && { bytes: await made.arrayBuffer(), headers: made.headers },
    );
    kept.set(key, one);
  }
  let found: Kept | null = null;
  try {
    found = await one;
  } finally {
    if (!found && kept.get(key) === one) kept.delete(key);
  }
  if (!found) return null;
  if (kept.get(key) === one) {
    sizes.delete(key);
    sizes.set(key, found.bytes.byteLength);
  }
  let total = [...sizes.values()].reduce((sum, size) => sum + size, 0);
  for (const [old, size] of sizes) {
    if (total <= MAX_KEPT) break;
    total -= size;
    sizes.delete(old);
    kept.delete(old);
  }
  return new Response(found.bytes, { headers: found.headers });
}

const MAX_PAGES = 64 * 1024 * 1024;
const pages = new Map<string, { bytes: ArrayBuffer; init: ResponseInit }>();
let pagesSize = 0;

/** Pages revalidate keeps, in this process. The oldest go first. */
const pageStore: Host["pages"] = {
  async get(key) {
    const page = pages.get(key.href);
    return page && new Response(page.bytes, page.init);
  },
  async put(key, response) {
    await pageStore!.delete(key);
    const bytes = await response.arrayBuffer();
    pages.set(key.href, { bytes, init: { status: response.status, headers: response.headers } });
    pagesSize += bytes.byteLength;
    for (const [old, { bytes }] of pages) {
      if (pagesSize <= MAX_PAGES) break;
      pages.delete(old);
      pagesSize -= bytes.byteLength;
    }
  },
  async delete(key) {
    pagesSize -= pages.get(key.href)?.bytes.byteLength ?? 0;
    return pages.delete(key.href);
  },
};

export const host: Host = { files, resize, keep, pages: pageStore };

/** The whole site, on anything that has Node's modules. `paths` are those the code answers, when there's no file. */
export function serve(app: App, url: string, paths: RegExp[]) {
  open(fileURLToPath(new URL("../client/", url)));
  return {
    async fetch(request: Request, ...given: unknown[]): Promise<Response> {
      const { pathname } = new URL(request.url);
      const reads = request.method === "GET" || request.method === "HEAD";
      const isFile =
        reads &&
        (find(pathname) || built.redirects.some(({ from, exact }) => exact && from.test(pathname)));
      if (!(await app.first(pathname)) && (isFile || !paths.some((one) => one.test(pathname))))
        return files(request);
      // Hosts have it in different places.
      const context = given.find(
        (one) => typeof (one as ExecutionContext | null)?.waitUntil === "function",
      );
      return app.fetch(request, undefined, context as ExecutionContext | undefined);
    },
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}
