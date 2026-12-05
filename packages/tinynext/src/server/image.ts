import { bindings } from "virtual:tinynext/env";
import { deviceSizes, formats, imageSizes, patterns, qualities } from "virtual:tinynext/images";

import type { Context } from "./routing.js";

const sizes = [...imageSizes, ...deviceSizes];
const allowed = patterns.map((source) => new RegExp(source));
const DAY = 24 * 60 * 60;
const TIMEOUT = 7000;

/** Whether it's a URL in images.remotePatterns. */
export const isAllowed = (src: string) =>
  URL.canParse(src) && allowed.some((pattern) => pattern.test(new URL(src).href));

/** An image of the site or of another, in a size pages have and a format the browser has. */
export async function resize({ request, url, after }: Context): Promise<Response> {
  const src = url.searchParams.get("url") ?? "";
  const width = Number(url.searchParams.get("w"));
  const quality = Number(url.searchParams.get("q"));
  const at = URL.parse(src, url);
  const isOwn = src.startsWith("/") && at?.origin === url.origin;
  if (!at || !(isOwn || isAllowed(src)))
    return new Response("url isn't in images.remotePatterns.", { status: 400 });
  if (!sizes.includes(width) || !qualities.includes(quality))
    return new Response("w or q isn't one the site has.", { status: 400 });

  const original = new Response(null, { status: 302, headers: { location: at.href } });
  const accept = request.headers.get("accept") ?? "";
  const format = formats.find((one) => accept.includes(one));
  if (!format || !bindings?.IMAGES) return original;
  const cache = (caches as unknown as { default: Cache }).default;
  at.hash = "";
  const file = isOwn ? await bindings.ASSETS.fetch(at) : null;
  // A file is the same at any URL that has it, so it's made once.
  const id = file?.headers.get("etag") ?? at.href;
  const key = new URL(url.pathname, url);
  key.search = String(new URLSearchParams({ id, w: String(width), q: String(quality), format }));
  const kept = await cache.match(key);
  if (kept) {
    await file?.body?.cancel();
    return kept;
  }
  try {
    // Not where an allowed site redirects to, which could be any site.
    const from =
      file ?? (await fetch(at, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT) }));
    if (!from.ok || !from.body || !/^image\/(?!svg)/.test(from.headers.get("content-type") ?? ""))
      return original;
    const made = await bindings.IMAGES.input(from.body)
      .transform({ width })
      .output({ format, quality });
    const response = new Response(made.response().body, {
      headers: {
        "content-type": format,
        "cache-control": `public, max-age=${DAY}`,
        vary: "accept",
      },
    });
    after.push(() => cache.put(key, response.clone()));
    return response;
  } catch (error) {
    console.error(error);
    return original;
  }
}
