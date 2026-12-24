import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { normalizePath } from "vite";

import type { PageTags } from "../document.js";
import type { ImageOptions } from "./images.js";
import type { MdxOptions } from "./mdx.js";
import type { Budget } from "./report.js";
import { scanRoutes } from "./routes.js";
import type { Routes } from "./routes.js";
import { hash, scanSources } from "./sources.js";
import type { Sources } from "./sources.js";

/** dist/, which holds the code that runs in the browser and on the server. */
export const runtime = (file: string) =>
  normalizePath(fileURLToPath(new URL(`../${file}.js`, import.meta.url)));

const DIST = normalizePath(fileURLToPath(new URL("../", import.meta.url)));

export interface Options {
  /** Adds server-rendered pages, live parts, actions and API routes, on Node.js or anything that takes a fetch handler. */
  server?: boolean;
  /** The same on Cloudflare Workers, with bindings. An object is options of Cloudflare's plugin. */
  workers?: boolean | object;
  /** What next.config has as `images`. */
  images?: ImageOptions;
  /** What Sätteri compiles MDX with. */
  mdx?: MdxOptions;
  /** Gzipped kilobytes of JavaScript and CSS a page may load with itself. The build fails past them. */
  budget?: Budget;
}

export interface Island {
  id: string;
  /** From the project's root. */
  file: string;
  name: string;
  /** The package it's from, what imports that, and where the browser's code has it. */
  source?: string;
  importer?: string;
  from?: { file: string; name: string };
  /** When it hydrates, if its file exports `hydrate`. */
  start?: Start;
}

/** What a client file can export as `hydrate`. */
export const STARTS = ["use", "visible", "idle", "load"] as const;
export type Start = (typeof STARTS)[number];

/** What the plugins know about the site they build. */
export class Site {
  root = "";
  /** Vite's public folder, which can have a 404.html of its own. */
  publicDir = "";
  dev = false;
  outDir = "dist";
  assetsDir = "assets";
  readonly workers: boolean;
  /** Whether there's code for each request, on Workers or elsewhere. */
  readonly server: boolean;
  /** Client components, as the server build finds them. */
  islands = new Map<string, Island>();
  /** The modules in each stylesheet, once the server code is built. */
  styles = new Map<string, string[]>();
  /** Files with server actions, as the server build finds them. */
  actions = new Set<string>();
  /** Which of what costs something the code uses, once the server code is built. */
  uses = new Set<string>();
  /** Modules and what they import, once the server code is built. */
  graph = new Map<string, string[]>();
  /** How long the code of the site's own modules is, once the server code is built. */
  lengths = new Map<string, number>();
  /** Route files the server needs, once the pages are rendered. */
  dynamic: Set<string> | null = null;
  /** Each route's revalidate, where the server keeps what it makes. */
  kept = new Map<string, number>();
  /** This build's, which is in the keys of the pages it keeps. */
  readonly version = crypto.randomBytes(6).toString("hex");
  /** RegExps of the paths the server's code answers, when there's no file. */
  paths: string[] = [];
  /** Scripts and styles of the pages the server renders. */
  tags: Record<string, PageTags> = {};
  /** Component ids, by page script. */
  scripts = new Map<string, string[]>();
  /** Those of pages that have one with a start of its own in another's JSX. */
  nested = new Set<string>();
  shared = new Set<string>();
  /** The paths generateStaticParams lists, by route file. */
  listed = new Map<string, string[]>();
  flags = {
    SLOTS: true,
    ACTIONS: true,
    TYPES: true,
    LAZY: false,
    NESTED: false,
    NAVIGATE: true,
    IDS: true,
    CATCH: true,
    FIELDS: true,
    COMMANDS: true,
    VISIBLE: true,
    WAITS: true,
    FONTS: false,
    POINT: false,
  };
  /** Client components with a library or a start of their own, which the page's script fetches. */
  lazy = new Set<string>();
  /** Whether images can be asked for that the build doesn't make. */
  resizes = false;
  /** The files of fonts that are fetched first, by their stylesheet. */
  fonts = new Map<string, string[]>();
  /** The @font-face rules of fonts that wait until the page is idle, and where their URLs are from, by their stylesheet. */
  idleFonts = new Map<string, { css: string; dir: string }>();
  /** Signs what server actions are bound to. Stable across deploys with NEXT_SERVER_ACTIONS_ENCRYPTION_KEY. */
  readonly key: string;
  /** CSS modules already included in the server's stylesheets. */
  serverCss = new Set<string>();
  /** Whether a package uses what React 19 added. */
  react19 = false;
  #sources: Sources | null = null;
  #routes: Routes | null = null;
  #reached = new Map<string, Set<string>>();

  constructor(readonly options: Options) {
    this.workers = !!options.workers;
    this.server = this.workers || !!options.server;
    const configured = process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY;
    this.key = configured
      ? crypto.createHash("sha256").update(configured).digest("base64")
      : crypto.randomBytes(32).toString("base64");
  }

  /** The environment whose code renders pages while building. */
  get renderer() {
    return this.workers || (this.server && !this.dev) ? "prerender" : "ssr";
  }

  isServer(environment: string) {
    return environment === "ssr" || environment === "prerender";
  }

  /** Whether it's our own code, which runs in the browser or on the server. */
  isRuntime(file: string) {
    return file.startsWith(DIST);
  }

  rel(id: string) {
    return normalizePath(path.relative(this.root, id.split("?")[0]!));
  }

  /** The app folder's routes: cached and invalidated on file add/remove in dev, once per build. */
  routes(fresh = false) {
    if (fresh) this.#routes = null;
    return (this.#routes ??= scanRoutes(this.root, this.#builtInNotFound()));
  }

  /** Next.js's own 404 page, unless public/ has a 404.html. */
  #builtInNotFound() {
    if (this.publicDir && fs.existsSync(path.join(this.publicDir, "404.html"))) return undefined;
    return { page: runtime("server/not-found"), document: runtime("server/global-not-found") };
  }

  forgetRoutes() {
    this.#routes = null;
  }

  forgetReach() {
    this.#reached.clear();
  }

  /** The client components of error.tsx files, which show when a client component fails. */
  catchers() {
    const files = new Set(this.routes().routes.flatMap(({ error }) => (error ? [error.file] : [])));
    return new Set(
      [...this.islands.values()].filter(({ file }) => files.has(file)).map(({ id }) => id),
    );
  }

  sources() {
    return (this.#sources ??= scanSources(this.root, ["public", this.outDir]));
  }

  /** Files of the project's own that start something in the browser. */
  entries() {
    const { instrumentation } = this.routes();
    return [...this.sources().client, ...(instrumentation ? [instrumentation] : [])];
  }

  /** Whether a file got or lost a directive. */
  forgetSources() {
    const before = JSON.stringify(this.#sources);
    this.#sources = null;
    return JSON.stringify(this.sources()) !== before;
  }

  /** Files with server actions, by the id those have. Those nothing imports have no endpoint. */
  actionFiles() {
    const { server, inline } = this.sources();
    const files = this.dev ? [...server, ...inline] : [...this.actions];
    return new Map(files.map((file) => [hash(file), file]));
  }

  islandsIn(file: string) {
    return [...this.islands.values()].filter((island) => island.file === file);
  }

  /** Every module a file imports. */
  reach(file: string, seen?: Set<string>) {
    if (seen) {
      if (seen.has(file)) return seen;
      for (const one of this.reach(file)) seen.add(one);
      return seen;
    }
    let cached = this.#reached.get(file);
    if (!cached) {
      cached = new Set<string>();
      const visit = (id: string) => {
        if (cached!.has(id)) return;
        cached!.add(id);
        for (const next of this.graph.get(id) ?? []) visit(next);
      };
      visit(file);
      this.#reached.set(file, cached);
    }
    return cached;
  }
}
