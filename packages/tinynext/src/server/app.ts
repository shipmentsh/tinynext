import { h } from "preact";
import type { ComponentChildren, FunctionComponent, VNode } from "preact";
import { bindings, dev, resizes, workers } from "virtual:tinynext/env";
import { tagsFor } from "virtual:tinynext/tags";

import type { Live } from "../client/live.js";
import { RETRY, toDocument } from "../document.js";
import type { Rendered } from "../document.js";
import { handleAction } from "./actions.js";
import { resize } from "./image.js";
import type { Later } from "./islands.js";
import { head, metadataFiles } from "./metadata.js";
import type { ImageFile, ImageModule, Links, MetadataModule } from "./metadata.js";
import { cutPart, renderPage } from "./render.js";
import { NextRequest, buildRequest } from "./request.js";
import {
  NotFound,
  ReadsRequest,
  Redirect,
  Shared,
  maybeStore,
  read,
  reading,
  request as readRequest,
  run,
  store,
} from "./store.js";
import type { Store } from "./store.js";
import { Suspense } from "./suspense.js";

type Params = Record<string, string | string[]>;

interface Module extends MetadataModule, ImageModule {
  default: FunctionComponent<Record<string, unknown>> & (() => unknown);
  generateStaticParams?: (props: { params: Params }) => Params[] | Promise<Params[]>;
  [method: string]: unknown;
}

type Load = () => Promise<Module>;

export interface Route {
  kind: "page" | "route" | "metadata" | "image";
  /** The file, from the project's root. It's the route's name everywhere. */
  file: string;
  /** Such as /blog/[slug]. */
  path: string;
  pattern: RegExp;
  keys: { name: string; rest: boolean; optional: boolean }[];
  load: Load;
  layouts: Load[];
  /** The files whose styles and client components the page may have. */
  files: string[];
  error?: { load: Load; layouts: number };
  /** Icon links, and the images of its social cards. */
  links: Links;
  /** Whether built files share its paths, so they're looked for first. */
  shared?: boolean;
  /** What generateStaticParams lists, when it has one. Other paths are 404. */
  paths?: string[];
}

export interface AppOptions {
  routes: Route[];
  notFound: Route | null;
  actions: Record<string, () => Promise<Record<string, unknown>>>;
}

export interface Context {
  request: Request;
  url: URL;
  after: Store["after"];
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

/** What the build asks for one path. */
export type Prerendered =
  | { kind: "page"; page: Rendered }
  /** Its bytes are the characters of `body`. */
  | { kind: "file"; body: string; headers: Record<string, string> }
  | { kind: "dynamic"; reads: string }
  | { kind: "redirect"; to: string; status: number }
  | { kind: "notFound" }
  | { kind: "error"; message: string };

export interface Listed {
  file: string;
  path?: string;
  /** Why it can't be built. */
  dynamic?: string;
}

const LOADING = /\/loading\.\w+$/;

/** A function that loads the page again, in the browser. */
const RELOAD = Object.assign(() => {}, { $action: "" });

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const HTML = "text/html; charset=utf-8";

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

export function createApp({ routes, notFound, actions }: AppOptions) {
  function match(route: Route, path: string): Params | null {
    const found = route.pattern.exec(path);
    if (!found) return null;
    const params: Params = {};
    route.keys.forEach(({ name, rest }, i) => {
      const value = found[i + 1];
      if (value !== undefined) params[name] = rest ? value.split("/").map(decode) : decode(value);
    });
    return params;
  }

  function find(path: string): [Route, Params] | null {
    for (const route of routes) {
      const params = match(route, path);
      if (params) return [route, params];
    }
    return null;
  }

  /** What generateStaticParams says, in its layouts first. null when that leaves a param out. */
  async function staticParams(route: Route): Promise<Params[] | null> {
    const modules = await Promise.all([...route.layouts, route.load].map((load) => load()));
    // An image is made for the paths its page is.
    if (route.kind === "image" && !modules.at(-1)!.generateStaticParams) {
      const at = route.path.replace(/\/[^/]+$/, "") || "/";
      const beside = routes.find(({ kind, path }) => kind === "page" && path === at);
      if (beside) return staticParams(beside);
    }
    const generators = modules.filter((module) => module.generateStaticParams);
    if (!generators.length) return null;
    return run({ request: null, url: new URL("http://localhost") }, async () => {
      let all: Params[] = [{}];
      for (const module of generators) {
        const next = await Promise.all(
          all.map(async (params) =>
            (await module.generateStaticParams!({ params })).map((own) => ({ ...params, ...own })),
          ),
        );
        all = next.flat();
      }
      const needed = route.keys.filter(({ optional }) => !optional);
      return all.every((params) => needed.every(({ name }) => name in params)) ? all : null;
    });
  }

  /** The page in its layouts, or what replaces it in the first `layouts` of them. */
  async function page(
    route: Route,
    params: Params,
    url: URL,
    status = 200,
    failed?: { digest: string },
  ) {
    function search() {
      const values: Record<string, string | string[]> = {};
      for (const key of new Set(url.searchParams.keys())) {
        const all = url.searchParams.getAll(key);
        values[key] = all.length > 1 ? all : all[0]!;
      }
      return values;
    }
    let found: Promise<object> | undefined;
    const props = {
      params: Promise.resolve(params),
      // Reading it is what makes a page dynamic, so it's only read when awaited.
      searchParams: {
        $now: () => (store().request ? search() : {}),
        then: (...args: Parameters<Promise<object>["then"]>) =>
          (found ??= Shared.resolve(read("searchParams", search))).then(...args),
      } satisfies Later & { then: unknown },
    };
    const layouts = await Promise.all(route.layouts.map((load) => load()));
    const own = await (failed ? route.error!.load() : route.load());
    layouts.forEach((module, i) => configure(module, route.files[i]!));
    configure(own, route.file);
    const above = failed ? layouts.slice(0, route.error!.layouts) : layouts;
    let tree: ComponentChildren = failed
      ? h(own.default, {
          // What went wrong stays on the server, as in Next.js. The digest finds it in the logs.
          error: { message: "This page failed to render.", digest: failed.digest },
          retry: RELOAD,
          reset: RELOAD,
        })
      : h(own.default, props);
    for (const [i, layout] of [...above.entries()].reverse())
      tree = LOADING.test(route.files[i]!)
        ? h(Suspense, { fallback: h(layout.default, null) }, tree)
        : h(layout.default, { params: props.params, children: tree });
    const images = async (files: ImageFile[] = []) =>
      Promise.all(
        files.map(async ({ load, ...image }): Promise<ImageFile> => {
          if (!load) return image;
          const { alt, size, contentType = "image/png" } = await load();
          return { url: fill(image.url, params), type: contentType, ...size, alt };
        }),
      );
    const { openGraph, twitter } = route.links;
    const links = {
      ...route.links,
      ...(openGraph && { openGraph: await images(openGraph) }),
      ...(twitter && { twitter: await images(twitter) }),
      path: url.pathname,
      leaf: route.files.findIndex((file) => folder(file) === folder(route.file)),
    };
    const modules = [...above, ...(failed ? [] : [own])];
    const metadata = await reading(() => head(modules, props, links));
    return renderPage(tree as VNode, metadata, status);
  }

  const document = (route: Route, rendered: Rendered) =>
    new Response(toDocument(rendered, tagsFor(route, rendered)), {
      status: rendered.status,
      headers: { "content-type": HTML, "cache-control": "private, no-store" },
    });

  async function missing({ request, url, after }: Context) {
    if (notFound)
      try {
        return await run({ request: workers ? request : null, url, after }, async () =>
          document(notFound, await page(notFound, {}, url, 404)),
        );
      } catch (error) {
        // Its layout has none either.
        if (error instanceof Redirect) return redirectTo(error);
        if (!(error instanceof NotFound)) throw error;
      }
    const file = await bindings?.ASSETS.fetch(new URL("/404", url));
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
    const at = part ? URL.parse(part.get("u") ?? "/", url.origin) : url;
    if (at?.origin !== url.origin) return new Response(null, { status: 400 });
    if (!part && at.pathname.length > 1 && at.pathname.endsWith("/")) {
      const to = at.pathname.replace(/\/+$/, "").replace(/^\/+/, "/") || "/";
      return new Response(null, { status: 308, headers: { location: to + at.search } });
    }

    let found = find(at.pathname);
    const isBuilt = !found?.[0].paths || found[0].paths.includes(fill(found[0].path, found[1]));
    // The 404 page has live parts too, and is the file where there's no page.
    if (part && notFound && !(found && isBuilt)) found = [notFound, {}];
    else if (!isBuilt) return missing(context);
    if (!found) return bindings && !dev ? bindings.ASSETS.fetch(request) : missing(context);
    const [route, params] = found;
    const reading = request.method === "GET" || request.method === "HEAD";
    if (part && (route.kind !== "page" || !reading)) return new Response(null, { status: 404 });
    if (route.shared && reading && !part) {
      const file = await bindings!.ASSETS.fetch(request);
      if (file.status !== 404) return file;
    }
    if (dev && !(await isListed(route, params))) return missing(context);
    if (route.kind === "route") return callRoute(route, params, context);
    if (!reading) return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    if (route.kind === "metadata")
      return run({ request, url, after }, async () => metadataResponse(route));
    if (route.kind === "image")
      return run({ request: workers ? request : null, url, params, after }, async () =>
        draw(route, params),
      );

    // Client components in a live part are numbered apart from the page's own.
    const base = part ? 1000 : 0;
    const init: Partial<Store> = { part: !!part, nextIsland: base, nextSlot: base };
    const inStore = <T>(fn: () => Promise<T>) =>
      run({ ...init, request: workers ? request : null, url: at, params, after }, fn);
    try {
      return await inStore(async () => {
        const rendered = await page(route, params, at);
        if (!workers && rendered.live.length) throw new ReadsRequest(rendered.reads.join(", "));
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
      if (!route.error || part || dev) throw error;
      const digest = crypto.randomUUID().slice(0, 8);
      console.error(`${route.file} failed, digest ${digest}:`, error);
      return inStore(async () => document(route, await page(route, params, at, 500, { digest })));
    }
  }

  /** Whether the build makes this page. Always, but for the params generateStaticParams left out. */
  async function isListed(route: Route, params: Params) {
    if (!route.keys.length) return true;
    const all = await staticParams(route);
    const path = fill(route.path, params);
    return all ? all.some((one) => fill(route.path, one) === path) : workers;
  }

  const metadataResponse = async (route: Route) => {
    const { type, write } = metadataFiles[route.path.split("/").at(-1)!]!;
    const value: unknown = await (await route.load()).default();
    return new Response(write(value), { headers: { "content-type": type } });
  };

  async function draw(route: Route, params: Params) {
    const module = await route.load();
    if (module.generateImageMetadata)
      throw new Error(`${route.file}: generateImageMetadata isn't supported.`);
    const props = { params: Promise.resolve(params) };
    return (module.default as (props: object) => Response | Promise<Response>)(props);
  }

  async function callRoute(route: Route, params: Params, { request, url, after }: Context) {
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
        return withCookies((await handler(asked, { params: Promise.resolve(params) })) as Response);
      } catch (error) {
        if (error instanceof Redirect) return withCookies(redirectTo(error));
        if (error instanceof NotFound) return new Response(null, { status: 404 });
        throw error;
      }
    });
  }

  const app = {
    async fetch(request: Request, _env?: unknown, worker?: ExecutionContext): Promise<Response> {
      const after: Store["after"] = [];
      try {
        return await respond({ request, url: new URL(request.url), after });
      } catch (error) {
        console.error(error);
        return dev ? devError(error) : new Response("Internal server error", { status: 500 });
      } finally {
        const work = runAll(after);
        worker?.waitUntil(work);
      }
    },

    /** Every path the build should render. */
    async list(): Promise<Listed[]> {
      const listed: Listed[] = [];
      for (const route of routes) {
        if (!route.keys.length) {
          listed.push({ file: route.file, path: route.path });
          continue;
        }
        const all = await staticParams(route);
        if (!all) listed.push({ file: route.file, dynamic: "no generateStaticParams" });
        for (const params of all ?? [])
          listed.push({ file: route.file, path: fill(route.path, params) });
      }
      if (notFound) listed.push({ file: notFound.file, path: "/404" });
      return listed;
    },

    async prerender({ file, path = "/" }: Listed): Promise<Prerendered> {
      const url = new URL(path, "http://localhost");
      const isNotFound = notFound?.file === file && path === "/404";
      const route = isNotFound ? notFound : routes.find((one) => one.file === file);
      const params = isNotFound ? {} : route && match(route, url.pathname);
      try {
        if (!route || !params) throw new Error(`No route for ${path}`);
        return await run({ request: null, url, params }, async (): Promise<Prerendered> => {
          if (route.kind === "page") {
            const rendered = await page(route, params, url, isNotFound ? 404 : 200);
            if (!rendered.live.length || store().caught.some((isCaught) => isCaught()))
              checkReads();
            await runAll(store().after);
            return { kind: "page", page: rendered };
          }
          const module = await route.load();
          configure(module, file);
          if (route.kind === "metadata") {
            const { body } = await toFile(await metadataResponse(route));
            return { kind: "file", body, headers: {} };
          }
          if (route.kind === "image") {
            const file = await toFile(await draw(route, params));
            checkReads();
            const { "content-type": type } = file.headers;
            return type === "image/png" ? { ...file, headers: {} } : file;
          }
          const other = METHODS.filter((name) => name !== "GET" && module[name]);
          if (other.length) return { kind: "dynamic", reads: other.join(", ") };
          if (typeof module.GET !== "function") throw new Error(`${file} exports no GET`);
          const response = (await module.GET(buildRequest(url), {
            params: Promise.resolve(params),
          })) as Response;
          checkReads();
          const { status, headers } = response;
          const to = headers.get("location");
          if (to && status > 300 && status < 400) return { kind: "redirect", to, status };
          if (status !== 200) return { kind: "dynamic", reads: `status ${status}` };
          return toFile(response);
        });
      } catch (error) {
        if (error instanceof ReadsRequest) return { kind: "dynamic", reads: error.what };
        if (error instanceof Redirect)
          return { kind: "redirect", to: error.to, status: error.status };
        if (error instanceof NotFound) return { kind: "notFound" };
        return {
          kind: "error",
          message: error instanceof Error ? (error.stack ?? error.message) : String(error),
        };
      }
    },
  };
  return app;
}

export type App = ReturnType<typeof createApp>;

const redirectTo = ({ status, to }: Redirect) =>
  new Response(null, { status, headers: { location: to } });

const live = (answer: Live) =>
  Response.json(answer, { headers: { "cache-control": "private, no-store" } });

async function toFile(response: Response) {
  const bytes = new Uint8Array(await response.arrayBuffer());
  return {
    kind: "file" as const,
    body: Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""),
    headers: Object.fromEntries(response.headers),
  };
}

/** What was read and caught still depends on the request. */
function checkReads() {
  const { reads } = store();
  if (reads.size) throw new ReadsRequest([...reads].join(", "));
}

const UNSUPPORTED = ["revalidate", "dynamicParams", "generateSitemaps"];

/** What Next.js has in a route's exports. */
function configure(module: Module, file: string) {
  if (module.dynamic === "force-dynamic" || module.revalidate === 0)
    readRequest('dynamic = "force-dynamic"');
  for (const name of UNSUPPORTED)
    if (module[name]) throw new Error(`${file}: ${name} isn't supported.`);
}

/** What after() has, and what that adds. */
async function runAll(after: Store["after"]) {
  while (after.length) await Promise.all(after.splice(0).map((run) => run().catch(console.error)));
}

const folder = (file: string) => file.slice(0, file.lastIndexOf("/"));

/** A path with its params in it. */
const fill = (path: string, params: Params) =>
  path.replace(/\/\[\[?(?:\.\.\.)?([^\]]+)\]\]?/g, (_, name: string) => {
    const value = params[name];
    const parts = Array.isArray(value) ? value : value === undefined ? [] : [value];
    return parts.map((part) => "/" + encodeURIComponent(part)).join("");
  }) || "/";

function withCookies(response: Response) {
  const setCookies = maybeStore()?.setCookies;
  if (!setCookies?.length) return response;
  const copy = new Response(response.body, response);
  for (const cookie of setCookies) copy.headers.append("set-cookie", cookie);
  return copy;
}

/** Vite's own error overlay, for an error on the server. */
function devError(error: unknown) {
  const { message, stack } = error instanceof Error ? error : new Error(String(error));
  const data = JSON.stringify({ message, stack }).replace(/</g, "\\u003c");
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Error</title><script type="module">import { ErrorOverlay, createHotContext } from "/@vite/client"; document.body.append(new ErrorOverlay(${data})); createHotContext("/").on("${RETRY}", () => location.reload())</script><body><noscript><pre>${stack?.replace(/</g, "&lt;")}</pre></noscript>`,
    { status: 500, headers: { "content-type": HTML } },
  );
}
