import { server } from "virtual:tinynext/env";

import type { Rendered } from "../document.js";
import type { AppOptions } from "./app.js";
import { draw, METHODS, metadataResponse } from "./handlers.js";
import { configure, page } from "./page.js";
import { buildRequest } from "./request.js";
import { fill, match, staticParams } from "./routing.js";
import { NotFound, ReadsRequest, Redirect, run, runAll, store } from "./store.js";

/** What the build asks for one path. */
export type Prerendered =
  /** `keep` is a revalidate that has no server to keep it. */
  | { kind: "page"; page: Rendered; keep?: number }
  /** Its bytes are the characters of `body`. */
  | { kind: "file"; body: string; headers: Record<string, string> }
  /** `keep` is its revalidate, and `live` whether it has live parts then. */
  | { kind: "dynamic"; reads: string; keep?: number; live?: boolean }
  | { kind: "redirect"; to: string; status: number }
  | { kind: "notFound" }
  | { kind: "error"; message: string };

export interface Listed {
  file: string;
  path?: string;
  /** Why it can't be built. */
  dynamic?: string;
}

/** Every path the build should render. */
export async function list({ routes, notFound }: Pick<AppOptions, "routes" | "notFound">) {
  const listed: Listed[] = [];
  for (const route of routes) {
    if (!route.keys.length) {
      listed.push({ file: route.file, path: route.path });
      continue;
    }
    const all = await staticParams(routes, route);
    if (!all) listed.push({ file: route.file, dynamic: "no generateStaticParams" });
    for (const params of all ?? [])
      listed.push({ file: route.file, path: fill(route.path, params) });
  }
  if (notFound) listed.push({ file: notFound.file, path: "/404" });
  return listed;
}

/** One path the build asks for. */
export async function prerender(
  { routes, notFound }: Pick<AppOptions, "routes" | "notFound">,
  { file, path = "/" }: Listed,
): Promise<Prerendered> {
  const url = new URL(path, "http://localhost");
  const isNotFound = notFound?.file === file && path === "/404";
  const route = isNotFound ? notFound : routes.find((one) => one.file === file);
  const params = isNotFound ? {} : route && match(route, url.pathname);
  try {
    if (!route || !params) throw new Error(`No route for ${path}`);
    return await run({ request: null, url, params }, async (): Promise<Prerendered> => {
      if (route.kind === "page") {
        const rendered = await page(route, params, url, isNotFound ? 404 : 200);
        if (!rendered.live.length || store().caught.some((isCaught) => isCaught())) checkReads();
        await runAll(store().after);
        return (
          kept(rendered.live.length > 0) ?? { kind: "page", page: rendered, keep: store().keep }
        );
      }
      const module = await route.load();
      configure(module, file);
      if (route.kind === "metadata") {
        const { body } = await toFile(await metadataResponse(route, params));
        checkReads();
        return { kind: "file", body, headers: {} };
      }
      if (route.kind === "image") {
        const file = await toFile(await draw(route, params));
        checkReads();
        const { "content-type": type } = file.headers;
        return type === "image/png" ? { ...file, headers: {} } : file;
      }
      const other = METHODS.filter((name) => name !== "GET" && module[name]);
      // revalidate keeps what GET answers, whatever other methods it has.
      const keeps = module.GET ? kept() : undefined;
      if (keeps) return keeps;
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
    if (error instanceof Redirect) return { kind: "redirect", to: error.to, status: error.status };
    if (error instanceof NotFound) return { kind: "notFound" };
    return {
      kind: "error",
      message: error instanceof Error ? (error.stack ?? error.message) : String(error),
    };
  }
}

/** With a server, a page that revalidates is made there, and kept. */
function kept(live?: boolean): Prerendered | undefined {
  const { keep } = store();
  if (server && keep) return { kind: "dynamic", reads: `revalidate = ${keep}`, keep, live };
}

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
