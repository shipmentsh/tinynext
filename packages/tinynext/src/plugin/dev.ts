import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import type {
  DepOptimizationOptions,
  EnvironmentModuleNode,
  Rolldown,
  RunnableDevEnvironment,
  ViteDevServer,
} from "vite";

import { RETRY } from "../document.js";
import type { App } from "../server/app.js";
import type { Site } from "./site.js";
import { DROPPED } from "./virtual.js";

export const STYLES = /\.(css|scss|sass|less|styl|stylus|pcss|postcss)$/;

/** The stylesheets a page's files import, in order. */
async function findCss(server: ViteDevServer, files: string[]) {
  const graph = server.environments.ssr.moduleGraph;
  const found = new Set<string>();
  const seen = new Set<EnvironmentModuleNode>();
  const visit = (module: EnvironmentModuleNode | undefined) => {
    if (!module || seen.has(module)) return;
    seen.add(module);
    const url = module.url.split("?")[0]!;
    // Vite inlines a stylesheet's @imports into it.
    if (STYLES.test(url)) return void found.add(url);
    for (const next of module.importedModules) visit(next);
  };
  for (const file of files) visit(await graph.getModuleByUrl("/" + file));
  return [...found];
}

/**
 * A page's styles in dev: one stylesheet that blocks the first paint, then the same files as modules,
 * so edits show up in place.
 */
export function serveCss(server: ViteDevServer) {
  server.middlewares.use("/@tinynext/css", (request, response, next) => {
    void (async () => {
      const query = new URL(request.url!, "http://localhost").searchParams;
      const urls = await findCss(server, query.getAll("f"));
      response.setHeader("cache-control", "no-store");
      if (query.has("module")) {
        response.setHeader("content-type", "text/javascript");
        response.end(
          urls.map((url) => `import ${JSON.stringify(url)};\n`).join("") +
            `document.querySelector("link[data-tinynext]")?.remove();`,
        );
        return;
      }
      const { client } = server.environments;
      const styles = await Promise.all(urls.map((url) => client.transformRequest(`${url}?direct`)));
      response.setHeader("content-type", "text/css");
      response.end(styles.map((style) => style?.code).join("\n"));
    })().catch(next);
  });
}

/** Renders pages in Node, where there's no Worker. */
export function serveNode(server: ViteDevServer) {
  server.middlewares.use((request, response, next) => {
    void (async () => {
      const { runner } = server.environments.ssr as RunnableDevEnvironment;
      const { default: app } = await runner.import<{ default: App }>("virtual:tinynext/app");
      await send(response, await app.fetch(toRequest(request)), request.method === "HEAD");
    })().catch(next);
  });
}

function toRequest(request: IncomingMessage) {
  const { originalUrl } = request as IncomingMessage & { originalUrl?: string };
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers))
    if (typeof value === "string" && !name.startsWith(":")) headers.set(name, value);
  const body = request.method !== "GET" && request.method !== "HEAD";
  return new Request(new URL(originalUrl ?? request.url!, `http://${request.headers.host}`), {
    method: request.method!,
    headers,
    ...(body && { body: Readable.toWeb(request) as ReadableStream, duplex: "half" as const }),
  });
}

async function send(response: ServerResponse, from: Response, head = false) {
  response.statusCode = from.status;
  response.setHeaders(from.headers);
  // The browser may have left.
  if (response.destroyed || head) {
    await from.body?.cancel();
    if (!response.destroyed) response.end();
    return;
  }
  if (from.body) await pipeline(Readable.fromWeb(from.body as never), response);
  else response.end();
}

/** Reloads pages once the server has dropped its old code, which a Worker does in its own time. */
export function reloader({ environments: { client, ssr } }: ViteDevServer) {
  let waiting = 0;
  let timer: NodeJS.Timeout | undefined;
  const reload = () => client!.hot.send({ type: "full-reload" });
  ssr!.hot.on(DROPPED, () => {
    if (!waiting) return;
    if (!--waiting) clearTimeout(timer);
    reload();
  });
  // Vite has bundled a package it just found. So the page that brought it may have failed, and in
  // workerd the next one too, which has some of the old code.
  const send = ssr!.hot.send.bind(ssr!.hot) as (...args: unknown[]) => void;
  ssr!.hot.send = (...args: unknown[]) => {
    const [message] = args as [{ type?: string; path?: string }];
    if (message.type === "full-reload" && message.path === "*")
      for (const wait of [500, 1500]) setTimeout(() => client!.hot.send(RETRY), wait);
    send(...args);
  };
  return () => {
    waiting++;
    clearTimeout(timer);
    // Code that was never loaded isn't dropped.
    timer = setTimeout(() => {
      waiting = 0;
      reload();
    }, 300);
  };
}

/** Whether the page reloads: when a file only the server has changes. Prefresh updates client components. */
export function reloads(site: Site, modules: EnvironmentModuleNode[]) {
  const seen = new Set<EnvironmentModuleNode>();
  const rendered = (module: EnvironmentModuleNode): boolean => {
    if (seen.has(module)) return false;
    seen.add(module);
    if (module.file && site.islandsIn(site.rel(module.file)).length) return false;
    if (!module.importers.size) return true;
    return [...module.importers].some(rendered);
  };
  return modules.some((module) => !(module.file && STYLES.test(module.file)) && rendered(module));
}

const REQUIRED = "\0tinynext:required:";

/** Keeps modules out of what Vite bundles of packages, which it looks for in .js files with JSX too. With `exclude` alone, Node gives the real ones to require(). */
export function shared(names: string[]): DepOptimizationOptions {
  const ids = new Set(names);
  const plugin: Rolldown.Plugin = {
    name: "tinynext:shared",
    resolveId(id, importer, { kind }) {
      if (!ids.has(id)) return null;
      if (kind === "require-call") return REQUIRED + id;
      return { id, external: "absolute" };
    },
    load(id) {
      if (!id.startsWith(REQUIRED)) return null;
      const from = JSON.stringify(id.slice(REQUIRED.length));
      return `import * as all from ${from};\nmodule.exports = { ...all, __esModule: true };`;
    },
  };
  return { exclude: names, rolldownOptions: { plugins: [plugin], moduleTypes: { ".js": "jsx" } } };
}
