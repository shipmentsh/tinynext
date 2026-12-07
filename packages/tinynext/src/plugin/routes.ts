import fs from "node:fs";
import path from "node:path";

import { normalizePath } from "vite";

import type { ImageFile, Links } from "../server/metadata.js";

export interface RouteFile {
  kind: "page" | "route" | "metadata" | "image";
  file: string;
  path: string;
  /** Source of the RegExp that matches its paths. */
  pattern: string;
  keys: { name: string; rest: boolean; optional: boolean }[];
  /** Its layouts, with the template and loading files between them. */
  layouts: string[];
  error?: { file: string; layouts: number };
  links: Links;
}

/** A file in app/ that's served as it is, such as an icon. */
export interface StaticFile {
  file: string;
  path: string;
}

export interface Routes {
  routes: RouteFile[];
  notFound: RouteFile | null;
  /** The file every page's script starts with. */
  instrumentation: string | null;
  statics: StaticFile[];
}

/** A route's own file, and those around it. */
export const filesOf = ({ layouts, file, error }: RouteFile) => [
  ...layouts,
  file,
  ...(error ? [error.file] : []),
];

const CODE = ["tsx", "ts", "jsx", "js"];
const ROUTE = /^(layout|template|page|route|not-found|error|loading)\.([jt]sx?|mdx)$/;
const IMAGES = ["ico", "svg", "png", "jpg", "jpeg", "gif"];
const TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  gif: "image/gif",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};
const METADATA: Record<string, string> = {
  sitemap: "sitemap.xml",
  robots: "robots.txt",
  manifest: "manifest.webmanifest",
};
const UNSUPPORTED = ["default", "global-error", "global-not-found", "forbidden", "unauthorized"];
/** Beside app/, or in the root. */
const UNSUPPORTED_ROOT = ["middleware", "proxy", "next.config", "instrumentation"];

export const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface Segment {
  text: string;
  key?: { name: string; rest: boolean; optional: boolean };
}

function parseSegment(text: string, where: string): Segment {
  // Next.js has it for a folder that starts with "_".
  text = text.replace(/^%5F/i, "_");
  const match = /^(\[)?\[(\.\.\.)?([^[\].]+)\](\])?$/.exec(text);
  if (!match) {
    if (/[[\]]/.test(text)) throw new Error(`${where}: "${text}" isn't a route segment.`);
    return { text };
  }
  const [, open, rest, name, close] = match;
  if (!!open !== !!close || (open && !rest))
    throw new Error(`${where}: "${text}" isn't a route segment. Use [[...${name}]].`);
  return { text, key: { name: name!, rest: !!rest, optional: !!open } };
}

function toPattern(segments: Segment[]) {
  const parts = segments.map(({ text, key }) => {
    if (!key) return "/" + escape(encodeURI(text));
    if (key.optional) return "(?:/(.+))?";
    return key.rest ? "/(.+)" : "/([^/]+)";
  });
  const source = parts.join("");
  if (!source) return "^/$";
  return segments.length === 1 && segments[0]!.key?.optional ? "^/(.+)?$" : `^${source}$`;
}

/** Static segments come before dynamic ones, and those before catch-alls. */
function order(a: string, b: string) {
  const rank = (text: string | undefined) =>
    text === undefined
      ? 0
      : !text.startsWith("[")
        ? 1
        : !text.includes("...")
          ? 2
          : text.startsWith("[[")
            ? 4
            : 3;
  const left = a.split("/").slice(1);
  const right = b.split("/").slice(1);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const by = rank(left[i]) - rank(right[i]);
    if (by) return by;
  }
  return a < b ? -1 : 1;
}

export function findAppDir(root: string) {
  for (const dir of ["app", "src/app"])
    if (fs.existsSync(path.join(root, dir))) return path.join(root, dir);
  throw new Error(`tinynext: no app/ folder in ${root}`);
}

/** A file of the root, or beside app/. */
export function findRootFile(root: string, name: string) {
  const dirs = [root, path.dirname(findAppDir(root))];
  const files = dirs.flatMap((dir) => CODE.map((type) => path.join(dir, `${name}.${type}`)));
  const found = files.find((file) => fs.existsSync(file));
  return found ? normalizePath(path.relative(root, found)) : null;
}

/** Reads the app/ folder. */
export function scanRoutes(root: string): Routes {
  const app = findAppDir(root);
  const routes: RouteFile[] = [];
  const statics: StaticFile[] = [];
  const problems: string[] = [];
  let notFound: RouteFile | null = null;
  const rel = (file: string) => normalizePath(path.relative(root, file));

  interface Above {
    segments: Segment[];
    layouts: string[];
    error?: { file: string; layouts: number };
    links: Links;
    /** Tags of icons, by name. */
    icons: Record<string, string>;
  }

  function walk(dir: string, above: Above) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const names = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name));
    const where = rel(dir);
    const find = (name: string, types: string[]) => {
      const type = types.find((one) => names.has(`${name}.${one}`));
      return type && `${where}/${name}.${type}`;
    };
    const { segments } = above;
    const base = segments.map(({ text }) => "/" + text).join("");
    const here = { ...above, links: { ...above.links }, icons: { ...above.icons } };

    for (const name of UNSUPPORTED) {
      const file = find(name, CODE);
      if (file) problems.push(`${file} isn't supported.`);
    }
    for (const entry of entries)
      if (entry.isDirectory() && /^(@|\(\.)/.test(entry.name))
        problems.push(`${where}/${entry.name}: parallel and intercepting routes aren't supported.`);

    for (const entry of entries) {
      if (!entry.isSymbolicLink()) continue;
      const target = path.join(dir, entry.name);
      let linkedRoutes = ROUTE.test(entry.name);
      if (!linkedRoutes)
        try {
          if (fs.statSync(target).isDirectory())
            linkedRoutes =
              fs.globSync("**/{page,route}.{tsx,ts,jsx,js,mdx}", { cwd: target }).length > 0;
        } catch {}
      if (linkedRoutes)
        problems.push(
          `${where}/${entry.name}: symbolic links aren't supported. A file here can export from where it points.`,
        );
    }

    const wrap = (name: string) => {
      const file = find(name, CODE);
      if (file) here.layouts = [...here.layouts, file];
    };
    wrap("layout");
    wrap("template");
    const error = find("error", CODE);
    if (error) here.error = { file: error, layouts: here.layouts.length };
    wrap("loading");

    const add = (kind: RouteFile["kind"], file: string, own = segments): RouteFile => ({
      kind,
      file,
      path: own.map(({ text }) => "/" + text).join("") || "/",
      pattern: toPattern(own),
      keys: own.flatMap(({ key }) => (key ? [key] : [])),
      layouts: kind === "page" || kind === "image" ? here.layouts : [],
      ...(kind === "page" && here.error && { error: here.error }),
      links: here.links,
    });
    /** Those made by code, such as icon.tsx. */
    const draw = (name: string): ImageFile[] => {
      const pattern = new RegExp(`^(${name}\\d*)\\.(${CODE.join("|")})$`);
      return [...names].sort().flatMap((file) => {
        const stem = pattern.exec(file)?.[1];
        if (!stem) return [];
        if (name.endsWith("icon") && segments.some(({ key }) => key))
          problems.push(`${where}/${file}: a dynamic folder has no icons of its own.`);
        routes.push(add("image", `${where}/${file}`, [...segments, { text: `${stem}.png` }]));
        return [{ url: `${base}/${stem}.png`, file: `${where}/${file}` }];
      });
    };
    /** The files with a name, or that and a number. */
    const serve = (name: string, types = IMAGES): ImageFile[] => {
      const pattern = new RegExp(`^(${name}\\d*)\\.(${types.join("|")})$`);
      return [...names].sort().flatMap((file) => {
        const [, stem, extension] = pattern.exec(file) ?? [];
        if (!stem) return [];
        const url = `${base}/${file}`;
        statics.push({ file: `${where}/${file}`, path: url });
        const alt = `${stem}.alt.txt`;
        return {
          url,
          type: TYPES[extension!],
          ...(names.has(alt) && { alt: fs.readFileSync(path.join(dir, alt), "utf8").trim() }),
        };
      });
    };
    const link = (rel: string, files: ImageFile[], more = "") =>
      files.map(
        ({ url, type }) =>
          `<link rel="${rel}" href="${url}"${more}${type ? ` type="${type}"` : ""}>`,
      );
    const own = {
      icon: link("icon", [...serve("icon"), ...draw("icon")]),
      apple: link("apple-touch-icon", [...serve("apple-icon"), ...draw("apple-icon")]),
      ...(dir === app && {
        favicon: link("icon", serve("favicon"), ' sizes="32x32"'),
        manifest: link(
          "manifest",
          find("manifest", CODE)
            ? [{ url: "/manifest.webmanifest" }]
            : serve("manifest", ["webmanifest", "json"]),
        ),
      }),
    };
    for (const [name, tags] of Object.entries(own))
      if (tags.length) here.icons[name] = tags.join("");
    here.links.head = Object.values(here.icons).join("");
    const openGraph = [...serve("opengraph-image"), ...draw("opengraph-image")];
    const twitter = [...serve("twitter-image"), ...draw("twitter-image")];
    if (openGraph.length) here.links.openGraph = openGraph;
    if (twitter.length) here.links.twitter = twitter;
    if (dir === app) {
      serve("robots", ["txt"]);
      serve("sitemap", ["xml"]);
    }

    const page = find("page", [...CODE, "mdx"]);
    const route = find("route", CODE);
    if (page && route) problems.push(`${where}: has both a page and a route file.`);
    if (page && !here.layouts.some((file) => /\/layout\.\w+$/.test(file)))
      problems.push(`${page}: no root layout above it.`);
    if (page) routes.push(add("page", page));
    if (route) routes.push(add("route", route));
    for (const [name, output] of Object.entries(METADATA)) {
      const file = find(name, CODE);
      if (file) routes.push(add("metadata", file, [...segments, { text: output }]));
    }
    const missing = find("not-found", CODE);
    if (missing && dir !== app) problems.push(`${missing}: only app/not-found is supported.`);
    else if (missing) notFound = { ...add("page", missing), path: "/404", pattern: "^/404$" };

    for (const entry of entries) {
      if (!entry.isDirectory() || /^[_.@]|^\(\.|^node_modules$/.test(entry.name)) continue;
      const group = /^\(.+\)$/.test(entry.name);
      const at = path.join(dir, entry.name);
      try {
        walk(at, {
          ...here,
          segments: group ? segments : [...segments, parseSegment(entry.name, rel(at))],
        });
      } catch (problem) {
        problems.push((problem as Error).message);
      }
    }
  }
  for (const name of UNSUPPORTED_ROOT)
    for (const dir of new Set([root, path.dirname(app)]))
      for (const type of [...CODE, "mjs"])
        if (fs.existsSync(path.join(dir, `${name}.${type}`)))
          problems.push(`${rel(path.join(dir, name))}.${type} isn't supported.`);
  walk(app, { segments: [], layouts: [], links: { head: "" }, icons: {} });
  const seen = new Map<string, string>();
  for (const { file, path: at } of routes) {
    const shape = at.replace(/\[([^\]]+)\]/g, (_, name: string) =>
      name.startsWith("...") ? "[...]" : "[]",
    );
    const other = seen.get(shape);
    if (other) problems.push(`${file} and ${other} are the same path.`);
    seen.set(shape, file);
  }
  if (problems.length) throw new Error(["tinynext: can't read app/", ...problems].join("\n  "));
  // A catch-all has the paths of the images in it too.
  const isImage = ({ kind }: RouteFile) => Number(kind === "image");
  routes.sort((a, b) => isImage(b) - isImage(a) || order(a.path, b.path));
  const instrumentation = findRootFile(root, "instrumentation-client");
  return { routes, notFound, instrumentation, statics };
}

/** The path as Cloudflare's run_worker_first writes it. An optional catch-all is also its folder. */
export function toGlobs(at: string) {
  const optional = /\/\[\[[^\]]+\]\]$/.test(at);
  const glob = at.replace(/\/\[\[[^\]]+\]\]$/, "/*").replace(/\[[^\]]+\]/g, "*");
  return optional && glob !== "/*" ? [glob.slice(0, -2), glob] : [glob];
}

export const globToRegExp = (glob: string) =>
  new RegExp("^" + glob.split("*").map(escape).join(".*") + "$");
