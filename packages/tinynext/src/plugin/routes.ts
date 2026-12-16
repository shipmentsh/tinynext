import fs from "node:fs";
import path from "node:path";

import { normalizePath } from "vite";

import { ID, type ImageFile, type Links } from "../server/metadata.js";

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
  /** Its parallel routes: what each @folder has for its path, passed to the layout at `layout`. */
  slots?: SlotFile[];
}

export interface SlotFile {
  name: string;
  layout: number;
  /** Its page, or default.tsx. */
  file: string;
  /** Layouts in the @folder. */
  layouts: string[];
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
  /** middleware.ts or proxy.ts. */
  middleware: string | null;
  statics: StaticFile[];
}

/** A route's own file, and those around it. */
export const filesOf = ({ layouts, file, error, slots = [] }: RouteFile) => [
  ...layouts,
  file,
  ...(error ? [error.file] : []),
  ...slots.flatMap((slot) => [...slot.layouts, slot.file]),
];

/** What imports a route's file: from the site's root, or as it is when it's tinynext's own. */
export const importOf = (file: string) => (path.isAbsolute(file) ? file : "/" + file);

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
const UNSUPPORTED = ["global-error", "forbidden", "unauthorized"];
/** Beside app/, or in the root. */
const UNSUPPORTED_ROOT = ["next.config", "instrumentation"];

export const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface Segment {
  text: string;
  key?: { name: string; rest: boolean; optional: boolean };
  /** What the path has after the param, such as ".png". */
  suffix?: string;
}

/** One of the files a function lists, like icon/[id].png. */
const listed = (type: string): Segment => ({
  text: `[${ID}].${type}`,
  key: { name: ID, rest: false, optional: false },
  suffix: `.${type}`,
});

/** Whether a file exports a name. */
const exportsName = (file: string, name: string) =>
  new RegExp(`\\bexport\\b[^;]*?\\b${name}\\b`).test(fs.readFileSync(file, "utf8"));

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
  const parts = segments.map(({ text, key, suffix }) => {
    if (!key) return "/" + escape(encodeURI(text));
    if (suffix) return "/([^/]+)" + escape(suffix);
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

/** A path with its params' names left out, so /[id] and /[slug] are the same. */
const shapeOf = (at: string) =>
  at
    .split("/")
    .filter(Boolean)
    .map((part) =>
      part.startsWith("[[...")
        ? "[[...]]"
        : part.startsWith("[...")
          ? "[...]"
          : part.startsWith("[")
            ? "[]"
            : part,
    )
    .join("/");

/** The default.tsx of the deepest folder the path is in. */
function deepest(defaults: Map<string, { file: string; layouts: string[] }>, shape: string) {
  const parts = shape ? shape.split("/") : [];
  for (let i = parts.length; i >= 0; i--) {
    const found = defaults.get(parts.slice(0, i).join("/"));
    if (found) return found;
  }
}

/** Reads the app/ folder. `builtIn` is Next.js's own 404 page, for a site without one. */
export function scanRoutes(root: string, builtIn?: { page: string; document: string }): Routes {
  const app = findAppDir(root);
  const routes: RouteFile[] = [];
  const statics: StaticFile[] = [];
  const problems: string[] = [];
  // Set in walk(), so not narrowed to null here.
  let notFound = null as RouteFile | null;
  const rel = (file: string) => normalizePath(path.relative(root, file));

  interface Above {
    segments: Segment[];
    layouts: string[];
    error?: { file: string; layouts: number };
    links: Links;
    /** Tags of icons, by name. */
    icons: Record<string, string>;
    /** Icons drawn by code that lists them, by name. */
    drawn: Record<string, (ImageFile & { rel: string })[]>;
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
    const here = {
      ...above,
      links: { ...above.links },
      icons: { ...above.icons },
      drawn: { ...above.drawn },
    };

    for (const name of UNSUPPORTED) {
      const file = find(name, CODE);
      if (file) problems.push(`${file} isn't supported.`);
    }
    for (const entry of entries)
      if (entry.isDirectory() && entry.name.startsWith("(."))
        problems.push(`${where}/${entry.name}: intercepting routes aren't supported.`);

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
      return file;
    };
    const layout = wrap("layout");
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
        const many = exportsName(path.join(dir, file), "generateImageMetadata");
        const own = many ? [{ text: stem }, listed("png")] : [{ text: `${stem}.png` }];
        routes.push(add("image", `${where}/${file}`, [...segments, ...own]));
        const url = `${base}/${many ? `${stem}/[${ID}]` : stem}.png`;
        return [{ url, file: `${where}/${file}`, ...(many && { many }) }];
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
    const drawn = {
      icon: [...serve("icon"), ...draw("icon")],
      apple: [...serve("apple-icon"), ...draw("apple-icon")],
    };
    const one = (files: ImageFile[]) => files.filter(({ many }) => !many);
    const own = {
      icon: link("icon", one(drawn.icon)),
      apple: link("apple-touch-icon", one(drawn.apple)),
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
    for (const [name, tags] of Object.entries(own)) {
      const files = drawn[name as keyof typeof drawn] ?? [];
      if (!tags.length && !files.length) continue;
      here.icons[name] = tags.join("");
      const rel = name === "apple" ? "apple-touch-icon" : "icon";
      here.drawn[name] = files.filter(({ many }) => many).map((file) => ({ ...file, rel }));
    }
    here.links.head = Object.values(here.icons).join("");
    const icons = Object.values(here.drawn).flat();
    if (icons.length) here.links.icons = icons;
    else delete here.links.icons;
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
    const rooted = here.layouts.some((file) => /\/layout\.\w+$/.test(file));
    if (page && !rooted) problems.push(`${page}: no root layout above it.`);
    const first = routes.length;
    if (page) routes.push(add("page", page));
    if (route) routes.push(add("route", route));
    for (const [name, output] of Object.entries(METADATA)) {
      const file = find(name, CODE);
      if (!file) continue;
      const many = name === "sitemap" && exportsName(path.join(root, file), "generateSitemaps");
      const own = many ? [{ text: name }, listed("xml")] : [{ text: output }];
      routes.push(add("metadata", file, [...segments, ...own]));
    }
    let missing = find("not-found", CODE);
    let whole = find("global-not-found", CODE);
    // Next.js's own, in a document of its own when app/ has no root layout.
    if (dir === app && builtIn && !missing && !whole) {
      if (rooted) missing = builtIn.page;
      else whole = builtIn.document;
    }
    if (missing && dir !== app) problems.push(`${missing}: only app/not-found is supported.`);
    else if (whole && dir !== app)
      problems.push(`${whole}: only app/global-not-found is supported.`);
    // global-not-found is a whole document, without the layouts.
    else if (whole)
      notFound = { ...add("page", whole), layouts: [], path: "/404", pattern: "^/404$" };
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
    const slots = entries.filter((entry) => entry.isDirectory() && entry.name.startsWith("@"));
    if (!slots.length) return;
    if (!layout) return void problems.push(`${where}: a @folder needs a layout.tsx beside it.`);
    const owner = here.layouts.indexOf(layout);
    const scanned = slots.map((entry) => ({
      name: entry.name.slice(1),
      where: `${where}/${entry.name}`,
      ...scanSlot(path.join(dir, entry.name)),
    }));
    const pages = routes.slice(first).filter(({ kind }) => kind === "page");
    const shapes = new Set(pages.map(({ path: at }) => shapeOf(at.slice(base.length))));
    // A path only a @folder has: default.tsx beside them is the page.
    for (const { pages: own } of scanned)
      for (const one of own) {
        const shape = shapeOf(one.segments.map(({ text }) => "/" + text).join(""));
        if (shapes.has(shape)) continue;
        shapes.add(shape);
        const fallback = find("default", CODE);
        if (!fallback) {
          problems.push(
            `${one.file}: there's no page at its path, so ${where}/default.tsx is needed.`,
          );
          continue;
        }
        const made = add("page", fallback, [...segments, ...one.segments]);
        routes.push(made);
        pages.push(made);
      }
    for (const route of pages) {
      const shape = shapeOf(route.path.slice(base.length));
      for (const { name, where: from, pages: own, defaults } of scanned) {
        const found =
          own.find(
            (one) => shapeOf(one.segments.map(({ text }) => "/" + text).join("")) === shape,
          ) ?? deepest(defaults, shape);
        if (!found) {
          problems.push(`${from}: no page for ${route.path} and no default.tsx.`);
          continue;
        }
        route.slots = [...(route.slots ?? []), { name, layout: owner, ...found }];
      }
    }
  }

  /** A @folder's pages and default.tsx files, with the layouts in it. */
  function scanSlot(
    dir: string,
    segments: Segment[] = [],
    layouts: string[] = [],
    found = {
      pages: [] as { segments: Segment[]; file: string; layouts: string[] }[],
      defaults: new Map<string, { file: string; layouts: string[] }>(),
    },
  ) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const where = rel(dir);
    const find = (name: string, types = CODE) => {
      const type = types.find((one) =>
        entries.some((entry) => entry.isFile() && entry.name === `${name}.${one}`),
      );
      return type && `${where}/${name}.${type}`;
    };
    for (const name of ["layout", "template"]) {
      const file = find(name);
      if (file) layouts = [...layouts, file];
    }
    const page = find("page", [...CODE, "mdx"]);
    if (page) found.pages.push({ segments, file: page, layouts });
    const fallback = find("default");
    if (fallback)
      found.defaults.set(shapeOf(segments.map(({ text }) => "/" + text).join("")), {
        file: fallback,
        layouts,
      });
    for (const entry of entries) {
      if (!entry.isDirectory() || /^[_.@]|^\(\./.test(entry.name)) continue;
      const group = /^\(.+\)$/.test(entry.name);
      const at = path.join(dir, entry.name);
      scanSlot(
        at,
        group ? segments : [...segments, parseSegment(entry.name, rel(at))],
        layouts,
        found,
      );
    }
    return found;
  }
  for (const name of UNSUPPORTED_ROOT)
    for (const dir of new Set([root, path.dirname(app)]))
      for (const type of [...CODE, "mjs"])
        if (fs.existsSync(path.join(dir, `${name}.${type}`)))
          problems.push(`${rel(path.join(dir, name))}.${type} isn't supported.`);
  walk(app, { segments: [], layouts: [], links: { head: "" }, icons: {}, drawn: {} });
  // A page at /404 stays the 404 page.
  const ours = notFound && Object.values(builtIn ?? {}).includes(notFound.file);
  if (ours && routes.some(({ path }) => path === "/404")) notFound = null;
  const seen = new Map<string, string>();
  for (const { file, path: at } of routes) {
    const shape = at.replace(/\[([^\]]+)\]/g, (_, name: string) =>
      name.startsWith("...") ? "[...]" : "[]",
    );
    const other = seen.get(shape);
    if (other) problems.push(`${file} and ${other} are the same path.`);
    seen.set(shape, file);
  }
  const [middleware, proxy] = ["middleware", "proxy"].map((name) => findRootFile(root, name));
  if (middleware && proxy) problems.push(`${middleware} and ${proxy} do the same: keep one.`);
  if (problems.length) throw new Error(["tinynext: can't read app/", ...problems].join("\n  "));
  // A catch-all has the paths of the images in it too.
  const isImage = ({ kind }: RouteFile) => Number(kind === "image");
  routes.sort((a, b) => isImage(b) - isImage(a) || order(a.path, b.path));
  const instrumentation = findRootFile(root, "instrumentation-client");
  return { routes, notFound, instrumentation, middleware: middleware ?? proxy ?? null, statics };
}

/** The path as Cloudflare's run_worker_first writes it. An optional catch-all is also its folder. */
export function toGlobs(at: string) {
  const optional = /\/\[\[[^\]]+\]\]$/.test(at);
  const glob = at.replace(/\/\[\[[^\]]+\]\]$/, "/*").replace(/\[[^\]]+\]/g, "*");
  return optional && glob !== "/*" ? [glob.slice(0, -2), glob] : [glob];
}

export const globToRegExp = (glob: string) =>
  new RegExp("^" + glob.split("*").map(escape).join(".*") + "$");
