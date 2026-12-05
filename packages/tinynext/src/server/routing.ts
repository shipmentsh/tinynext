import type { FunctionComponent } from "preact";
import { workers } from "virtual:tinynext/env";

import type { ImageModule, Links, MetadataModule } from "./metadata.js";
import { run } from "./store.js";
import type { Store } from "./store.js";

export type Params = Record<string, string | string[]>;

export interface Module extends MetadataModule, ImageModule {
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

export interface Context {
  request: Request;
  url: URL;
  after: Store["after"];
}

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** The params of a path, or null when it isn't the route's. */
export function match(route: Route, path: string): Params | null {
  const found = route.pattern.exec(path);
  if (!found) return null;
  const params: Params = {};
  route.keys.forEach(({ name, rest }, i) => {
    const value = found[i + 1];
    if (value !== undefined) params[name] = rest ? value.split("/").map(decode) : decode(value);
  });
  return params;
}

export function find(routes: Route[], path: string): [Route, Params] | null {
  for (const route of routes) {
    const params = match(route, path);
    if (params) return [route, params];
  }
  return null;
}

/** What generateStaticParams says, in its layouts first. null when that leaves a param out. */
export async function staticParams(routes: Route[], route: Route): Promise<Params[] | null> {
  const modules = await Promise.all([...route.layouts, route.load].map((load) => load()));
  // An image is made for the paths its page is.
  if (route.kind === "image" && !modules.at(-1)!.generateStaticParams) {
    const at = route.path.replace(/\/[^/]+$/, "") || "/";
    const beside = routes.find(({ kind, path }) => kind === "page" && path === at);
    if (beside) return staticParams(routes, beside);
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

/** Whether the build makes this page. Always, but for the params generateStaticParams left out. */
export async function isListed(routes: Route[], route: Route, params: Params) {
  if (!route.keys.length) return true;
  const all = await staticParams(routes, route);
  const path = fill(route.path, params);
  return all ? all.some((one) => fill(route.path, one) === path) : workers;
}

/** A path with its params in it. */
export const fill = (path: string, params: Params) =>
  path.replace(/\/\[\[?(?:\.\.\.)?([^\]]+)\]\]?/g, (_, name: string) => {
    const value = params[name];
    const parts = Array.isArray(value) ? value : value === undefined ? [] : [value];
    return parts.map((part) => "/" + encodeURIComponent(part)).join("");
  }) || "/";
