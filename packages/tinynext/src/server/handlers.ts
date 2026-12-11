import { server } from "virtual:tinynext/env";

import { metadataFiles } from "./metadata-files.js";
import { ID } from "./metadata.js";
import { NextRequest, buildRequest } from "./request.js";
import { entries } from "./routing.js";
import type { Context, Params, Route } from "./routing.js";
import { NotFound, Redirect, maybeStore, run } from "./store.js";

export const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

export const redirectTo = ({ status, to }: Redirect) =>
  new Response(null, { status, headers: { location: to } });

/** The params of a file a module lists, and that file's id. */
async function picked(route: Route, params: Params) {
  const { [ID]: id, ...own } = params;
  if (id === undefined) return { own, props: { params: Promise.resolve(own) } };
  const entry = (await entries(route, own)).find((one) => String(one.id) === id);
  if (!entry) throw new NotFound();
  return { own, props: { params: Promise.resolve(own), id: Promise.resolve(entry.id) } };
}

/** A file like sitemap.ts. */
export async function metadataResponse(route: Route, params: Params = {}) {
  const name = route.path.split("/").at(-1)!;
  const { type, write } = metadataFiles[name.endsWith(".xml") ? "sitemap.xml" : name]!;
  const { props } = await picked(route, params);
  const make = (await route.load()).default as (props: object) => unknown;
  const value = await make(props);
  return new Response(write(value), { headers: { "content-type": type } });
}

/** An image made by code, like opengraph-image.tsx. */
export async function draw(route: Route, params: Params) {
  const module = await route.load();
  const { props } = await picked(route, params);
  return (module.default as (props: object) => Response | Promise<Response>)(props);
}

/** A route.ts. As built, it answers as the build would, without the request. */
export async function callRoute(
  route: Route,
  params: Params,
  { request, url, after }: Context,
  asBuilt = false,
) {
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
  const own = server && !asBuilt ? request : null;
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
