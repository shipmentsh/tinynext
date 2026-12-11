import { dev, host, resizes, server } from "virtual:tinynext/env";
import { tagsFor } from "virtual:tinynext/tags";

import type { Live } from "../client/live.js";
import { RETRY } from "../document.js";
import { handleAction } from "./actions.js";
import { callRoute, draw, metadataResponse, redirectTo } from "./handlers.js";
import { resize } from "./image.js";
import { kept } from "./kept.js";
import type { Middleware } from "./middleware.js";
import { HTML, document, page } from "./page.js";
import { list, prerender } from "./prerender.js";
import type { Listed } from "./prerender.js";
import { cutPart } from "./render.js";
import { fill, find, isListed } from "./routing.js";
import type { Context, Route } from "./routing.js";
import { NotFound, ReadsRequest, Redirect, run, runAll } from "./store.js";
import type { Store } from "./store.js";

export type { Context, Route } from "./routing.js";
export type { Listed, Prerendered } from "./prerender.js";

export interface AppOptions {
  routes: Route[];
  notFound: Route | null;
  actions: Record<string, () => Promise<Record<string, unknown>>>;
  middleware?: Middleware;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

export function createApp(options: AppOptions) {
  const { routes, notFound, actions, middleware } = options;

  async function missing({ request, url, after }: Context) {
    if (notFound)
      try {
        return await run({ request: server ? request : null, url, after }, async () =>
          document(notFound, await page(notFound, {}, url, 404)),
        );
      } catch (error) {
        // Its layout has none either.
        if (error instanceof Redirect) return redirectTo(error);
        if (!(error instanceof NotFound)) throw error;
      }
    const file = await host?.files(new URL("/404", url));
    return new Response(file?.ok ? file.body : "Not found", {
      status: 404,
      headers: { "content-type": file?.ok ? HTML : "text/plain" },
    });
  }

  async function respond(context: Context): Promise<Response> {
    const { request, url, after } = context;
    const path = url.pathname;
    if (path.startsWith("/_actions/")) return handleAction(context, actions);
    if (resizes && path === "/_next/image") return resize(context);

    const part = path === "/_live" ? url.searchParams : null;
    const asked = part ? URL.parse(part.get("u") ?? "/", url.origin) : url;
    if (asked?.origin !== url.origin) return new Response(null, { status: 400 });
    const at = asked;
    if (!part && at.pathname.length > 1 && at.pathname.endsWith("/")) {
      const to = at.pathname.replace(/\/+$/, "").replace(/^\/+/, "/") || "/";
      return new Response(null, { status: 308, headers: { location: to + at.search } });
    }

    let found = find(routes, at.pathname);
    const isBuilt = !found?.[0].paths || found[0].paths.includes(fill(found[0].path, found[1]));
    // The 404 page has live parts too, and is the file where there's no page.
    if (part && notFound && !(found && isBuilt)) found = [notFound, {}];
    else if (!isBuilt) return missing(context);
    if (!found) return host && !dev ? host.files(request) : missing(context);
    const [route, params] = found;
    const reading = request.method === "GET" || request.method === "HEAD";
    if (part && (route.kind !== "page" || !reading)) return new Response(null, { status: 404 });
    if (route.shared && reading && !part) {
      const file = await host!.files(request);
      if (file.status !== 404) return file;
    }
    if (dev && !(await isListed(routes, route, params))) return missing(context);
    const answer = () =>
      route.kind === "route" ? callRoute(route, params, context) : renderPage(request);
    // Made as the build makes it, without the request, and with live parts the browser fetches.
    if (route.keep && reading && !part) {
      const plain = new URL(at.pathname, at.origin);
      const made = await kept(
        route.keep,
        plain,
        () =>
          route.kind === "route"
            ? callRoute(route, params, { request: new Request(plain), url: plain, after }, true)
            : renderPage(null),
        answer,
        after,
      );
      return request.method === "HEAD" ? bare(made) : made;
    }
    if (route.kind === "route") return answer();
    if (!reading) return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    if (route.kind === "metadata")
      return run({ request: server ? request : null, url, after }, async () =>
        metadataResponse(route, params),
      );
    if (route.kind === "image")
      return run({ request: server ? request : null, url, params, after }, async () =>
        draw(route, params),
      );

    return renderPage(request);

    async function renderPage(asked: Request | null) {
      // Client components in a live part are numbered apart from the page's own.
      const base = part ? 100000 : 0;
      const init: Partial<Store> = { part: !!part, nextIsland: base, nextSlot: base };
      const inStore = <T>(fn: () => Promise<T>) =>
        run({ ...init, request: server ? asked : null, url: at, params, after }, fn);
      try {
        return await inStore(async () => {
          const rendered = await page(route, params, at);
          if (!server && rendered.live.length) throw new ReadsRequest(rendered.reads.join(", "));
          if (!part) return document(route, rendered);
          const parts: Record<string, string> = {};
          for (const id of part.get("ids")?.split(",") ?? []) {
            const html = cutPart(rendered, id);
            if (html !== null) parts[id] = html;
          }
          const hasIslands = Object.values(parts).some((html) => html.includes("<!--$i"));
          return live({ parts, script: hasIslands ? tagsFor(route, rendered).part : undefined });
        });
      } catch (error) {
        if (error instanceof Redirect) return part ? live({ to: error.to }) : redirectTo(error);
        if (error instanceof NotFound) return missing({ ...context, url: at });
        if (error instanceof ReadsRequest || !route.error || part || dev) throw error;
        const digest = crypto.randomUUID().slice(0, 8);
        console.error(`${route.file} failed, digest ${digest}:`, error);
        return inStore(async () => document(route, await page(route, params, at, 500, { digest })));
      }
    }
  }

  return {
    async fetch(request: Request, _env?: unknown, worker?: ExecutionContext): Promise<Response> {
      const after: Store["after"] = [];
      try {
        return await (middleware
          ? middleware.handle(request, after, (onward, url) =>
              respond({ request: onward, url, after }),
            )
          : respond({ request, url: new URL(request.url), after }));
      } catch (error) {
        console.error(error);
        return dev ? devError(error) : new Response("Internal server error", { status: 500 });
      } finally {
        const work = runAll(after);
        worker?.waitUntil(work);
      }
    },
    /** Every path the build should render. */
    list: () => list(options),
    /** Whether middleware may run for a path, which then isn't only a file. */
    first: async (path: string) => (await middleware?.names(path)) ?? false,
    /** Where middleware may run, for the build. */
    middleware: async () => (await middleware?.paths()) ?? null,
    prerender: (listed: Listed) => prerender(options, listed),
  };
}

export type App = ReturnType<typeof createApp>;

/** A response to HEAD. */
const bare = (response: Response) => {
  void response.body?.cancel();
  return new Response(null, response);
};

const live = (answer: Live) =>
  Response.json(answer, { headers: { "cache-control": "private, no-store" } });

/** Vite's own error overlay, for an error on the server. */
function devError(error: unknown) {
  const { message, stack } = error instanceof Error ? error : new Error(String(error));
  const data = JSON.stringify({ message, stack }).replace(/</g, "\\u003c");
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Error</title><script type="module">import { ErrorOverlay, createHotContext } from "/@vite/client"; document.body.append(new ErrorOverlay(${data})); createHotContext("/").on("${RETRY}", () => location.reload())</script><body><noscript><pre>${stack?.replace(/</g, "&lt;")}</pre></noscript>`,
    { status: 500, headers: { "content-type": HTML } },
  );
}
