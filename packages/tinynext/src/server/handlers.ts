import { workers } from "virtual:tinynext/env";

import { metadataFiles } from "./metadata-files.js";
import { NextRequest, buildRequest } from "./request.js";
import type { Context, Params, Route } from "./routing.js";
import { NotFound, Redirect, maybeStore, run } from "./store.js";

export const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

export const redirectTo = ({ status, to }: Redirect) =>
  new Response(null, { status, headers: { location: to } });

/** A file like sitemap.ts. */
export async function metadataResponse(route: Route) {
  const { type, write } = metadataFiles[route.path.split("/").at(-1)!]!;
  const value: unknown = await (await route.load()).default();
  return new Response(write(value), { headers: { "content-type": type } });
}

/** An image made by code, like opengraph-image.tsx. */
export async function draw(route: Route, params: Params) {
  const module = await route.load();
  if (module.generateImageMetadata)
    throw new Error(`${route.file}: generateImageMetadata isn't supported.`);
  const props = { params: Promise.resolve(params) };
  return (module.default as (props: object) => Response | Promise<Response>)(props);
}

/** A route.ts. */
export async function callRoute(route: Route, params: Params, { request, url, after }: Context) {
  const module = await route.load();
  const method = request.method === "HEAD" && !module.HEAD ? "GET" : request.method;
  const handler = module[method];
  const allows = (name: string) =>
    module[name] || name === "OPTIONS" || (name === "HEAD" && module.GET);
  if (typeof handler !== "function" || !METHODS.includes(method))
    return new Response(null, {
      status: method === "OPTIONS" ? 204 : 405,
      headers: { allow: METHODS.filter((name) => allows(name)).join(", ") },
    });
  const own = workers ? request : null;
  return run({ request: own, url, after, writable: true }, async () => {
    try {
      const asked = own ? new NextRequest(own) : buildRequest(url);
      const response = withCookies(
        (await handler(asked, { params: Promise.resolve(params) })) as Response,
      );
      if (request.method === "HEAD" && !module.HEAD) {
        await response.body?.cancel();
        return new Response(null, { status: response.status, headers: response.headers });
      }
      return response;
    } catch (error) {
      if (error instanceof Redirect) return withCookies(redirectTo(error));
      if (error instanceof NotFound) return new Response(null, { status: 404 });
      throw error;
    }
  });
}

function withCookies(response: Response) {
  const setCookies = maybeStore()?.setCookies;
  if (!setCookies?.length) return response;
  const copy = new Response(response.body, response);
  for (const cookie of setCookies) copy.headers.append("set-cookie", cookie);
  return copy;
}
