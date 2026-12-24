import type { ImageFile, Links } from "../server/metadata.js";
import { imageConfig } from "./images.js";
import { filesOf, findRootFile, globToRegExp, importOf, toGlobs } from "./routes.js";
import type { RouteFile } from "./routes.js";
import { runtime } from "./site.js";
import type { Island, Site } from "./site.js";
import { hash } from "./sources.js";

const PREFIX = "virtual:tinynext/";
export const ids = {
  worker: PREFIX + "worker",
  /** What Node.js and others run: the site's handler, and a server with it. */
  handler: PREFIX + "handler",
  server: PREFIX + "server",
  prerender: PREFIX + "prerender",
  app: PREFIX + "app",
  empty: PREFIX + "empty",
  live: PREFIX + "live",
  mdx: PREFIX + "mdx",
  params: PREFIX + "root-params",
  page: (key: string) => `${PREFIX}page/${key}`,
  /** The rest of a page's script, when its first part only waits. */
  rest: (key: string) => `${PREFIX}rest/${key}`,
  part: (key: string) => `${PREFIX}part/${key}`,
  library: (source: string) => `${PREFIX}library/${source}`,
};

const text = JSON.stringify;

/** Loads `virtual:tinynext/*`. Everything the runtime knows about a site reaches it this way. */
export function loadVirtual(site: Site, id: string, environment: string): string | undefined {
  const [name = "", query = ""] = id.slice(PREFIX.length + 1).split("?");
  const at = (file: string) => text(importOf(file));
  /** Whether it's the code that renders every page. */
  const all = site.dev || environment === site.renderer;
  if (name.startsWith("page/")) return pageCode(site, name.slice(5), true);
  if (name.startsWith("rest/")) return pageCode(site, name.slice(5));
  if (name.startsWith("library/")) return libraryCode(site, name.slice(8));
  if (name.startsWith("part/"))
    return (
      pageCode(site, name.slice(5)) + `export { scan } from ${text(runtime("client/loader"))};`
    );
  switch (name) {
    case "worker":
      return `export { default } from "virtual:tinynext/app";\n${site.dev ? ACCEPT : ""}`;
    case "handler":
      return `import app from "virtual:tinynext/app";
import { serve } from ${text(runtime("server/files"))};
export default serve(app, import.meta.url, [${site.paths.map((one) => `new RegExp(${text(one)})`).join(", ")}]);`;
    case "server":
      // A file of its own, which finds the site's beside it.
      return `import { start } from ${text(runtime("server/node"))};
const { default: handler } = await import(/* @vite-ignore */ new URL("handler.js", import.meta.url).href);
start(handler);`;
    case "prerender":
      return `import app from "virtual:tinynext/app";
export default {
  async fetch(request) {
    const asked = await request.json();
    return Response.json(
      asked.file ? await app.prerender(asked) : asked.middleware ? await app.middleware() : await app.list(),
    );
  },
};`;
    case "app":
      return appCode(site, environment);
    case "empty":
      return "export {};";
    case "live":
      return `import ${text(runtime("client/live"))};`;
    case "dev": {
      const params = new URLSearchParams(query);
      const islands = params.get("i")!.split(",").filter(Boolean);
      return [`import "preact/debug";`, pageCode(site, islands)].join("\n");
    }
    case "env":
      return [
        hostCode(site, environment),
        `export const dev = ${site.dev}, server = ${site.server}, usesParams = ${all || site.uses.has("useParams")}, resizes = ${site.resizes};`,
        // Never in the browser's code.
        `export const key = ${text(environment === "client" ? "" : site.key)}, version = ${text(site.version)};`,
      ].join("\n");
    case "flags":
      return Object.entries({ ...site.flags, DEV: site.dev })
        .map(([key, on]) => `export const ${key} = ${on};`)
        .join("\n");
    case "images": {
      const { formats, unoptimized, loader, ...config } = imageConfig(site);
      const values = Object.entries({
        ...config,
        formats,
        extension: formats[0]!.split("/")[1],
        assets: `/${site.assetsDir}/`,
        unoptimized: unoptimized || site.dev,
        strings: site.server || site.isServer(environment),
      }).map(([key, value]) => `export const ${key} = ${text(value)};`);
      const own = loader
        ? `export { default as loader } from ${at(loader)};`
        : "export const loader = undefined;";
      return [...values, own].join("\n");
    }
    case "mdx": {
      const file = findRootFile(site.root, "mdx-components");
      return file
        ? `export { useMDXComponents } from ${at(file)};`
        : "export const useMDXComponents = () => ({});";
    }
    case "root-params":
      return [
        `import { store } from ${text(runtime("server/store"))};`,
        ...rootParams(site).map(
          (name) => `export const ${name} = async () => store().params.${name};`,
        ),
      ].join("\n");
    case "tags":
      return site.dev
        ? devTags
        : `const tags = ${text(site.tags)};
export const tagsFor = (route) => tags[route.file] ?? { head: "", foot: "" };`;
    default:
      return undefined;
  }

  function appCode(site: Site, environment: string) {
    const { routes, notFound } = site.routes();
    const load = (file: string) => `() => import(${at(file)})`;
    const images = (files: ImageFile[] = []) =>
      files.map(({ file, ...image }) =>
        file ? `{ url: ${text(image.url)}, load: ${load(file)} }` : text(image),
      );
    const links = ({ head, icons, openGraph, twitter }: Links) =>
      [
        `head: ${text(head)}`,
        ...(icons
          ? [
              `icons: [${icons.map(({ rel, url, file }) => `{ rel: ${text(rel)}, url: ${text(url)}, load: ${load(file!)} }`).join(", ")}]`,
            ]
          : []),
        ...(openGraph ? [`openGraph: [${images(openGraph).join(", ")}]`] : []),
        ...(twitter ? [`twitter: [${images(twitter).join(", ")}]`] : []),
      ].join(", ");
    const code = (route: RouteFile) => {
      return `{
  kind: ${text(route.kind)},
  file: ${text(route.file)},
  path: ${text(route.path)},
  pattern: new RegExp(${text(route.pattern)}),
  keys: ${text(route.keys)},
  load: ${load(route.file)},
  layouts: [${route.layouts.map(load).join(", ")}],
  files: ${text(filesOf(route))},
  links: { ${links(route.links)} },${route.slots ? `\n  slots: [${route.slots.map((slot) => `{ name: ${text(slot.name)}, layout: ${slot.layout}, file: ${text(slot.file)}, load: ${load(slot.file)}, layouts: [${slot.layouts.map(load).join(", ")}] }`).join(", ")}],` : ""}${route.error ? `\n  error: { load: ${load(route.error.file)}, layouts: ${route.error.layouts} },` : ""}${site.shared.has(route.file) ? "\n  shared: true," : ""}${site.listed.has(route.file) ? `\n  paths: ${text(site.listed.get(route.file))},` : ""}${site.kept.has(route.file) ? `\n  keep: ${site.kept.get(route.file)},` : ""}
}`;
    };
    const has = ({ file }: RouteFile) => all || site.dynamic?.has(file);
    const kept = routes.filter(has);
    const answers = site.dev || environment !== site.renderer;
    const actions = [...(answers ? site.actionFiles() : [])].map(
      ([id, file]) => `${text(id)}: ${load(file)}`,
    );
    const { middleware } = site.routes();
    if (middleware && !site.server)
      throw new Error(
        `tinynext: ${middleware} needs a server. Use tinynext({ server: true }), or { workers: true } for Cloudflare Workers.`,
      );
    return `import { createApp } from ${text(runtime("server/app"))};
${middleware ? `import { middleware } from ${text(runtime("server/middleware"))};\n` : ""}export default createApp({
routes: [${kept.map(code).join(", ")}],
notFound: ${notFound && has(notFound) ? code(notFound) : "null"},
actions: {${actions.join(", ")}},${middleware ? `\nmiddleware: middleware(${load(middleware)}, ${text(site.assetsDir)}),` : ""}
});
${site.dev && !site.workers ? ACCEPT : ""}`;
  }
}

function hostCode(site: Site, environment: string) {
  if (site.workers && site.isServer(environment))
    return `export { host } from ${text(runtime("server/workers"))};`;
  if (site.server && !site.dev && environment === "ssr")
    return `export { host } from ${text(runtime("server/files"))};`;
  return "export const host = null;";
}

/** The params in the paths of root layouts. */
const rootParams = (site: Site) => [
  ...new Set(
    site
      .routes()
      .routes.flatMap(({ layouts }) => [...(layouts[0] ?? "").matchAll(/\[(?:\.{3})?(\w+)\]/g)])
      .map(([, name]) => name!),
  ),
];

/** Client components of a package, in one script. */
const libraryCode = (site: Site, source: string) =>
  [...new Set([...site.scripts.values()].flat())]
    .map((id) => site.islands.get(id)!)
    .filter((island) => island.source === source)
    .map(({ id, from }) => `export { ${from!.name} as C${id} } from ${text(from!.file)};`)
    .join("\n");

/** The browser's entry: the loader with these client components. With the script's key, and no client component that has to start with the page, it's a smaller script that fetches the rest when it's time. */
/** A page's script by its key, or by its client components in dev. `wakes` says that it's what the page has first. */
function pageCode(site: Site, page: string | string[], wakes = false) {
  const key = String(page);
  const islands = typeof page === "string" ? site.scripts.get(page)! : page;
  const all = islands.map((id) => site.islands.get(id)!).filter(Boolean);
  const own = all.filter(({ id }) => !site.lazy.has(id));
  const lazy = all.filter(({ id }) => site.lazy.has(id));
  // Dev has a package as Vite bundles it.
  const name = ({ id, name, source }: Island) => (source && !site.dev ? "C" + id : name);
  const from = ({ file, source }: Island) => text(source ? ids.library(source) : "/" + file);
  const load = (island: Island) =>
    `${text(island.id)}: () => import(${from(island)}).then((m) => m.${name(island)})`;
  const { instrumentation } = site.routes();
  const first = instrumentation ? `import ${text("/" + instrumentation)};\n` : "";
  if (!islands.length) return first;
  const starts = Object.fromEntries(all.flatMap(({ id, start }) => (start ? [[id, start]] : [])));
  if (wakes && waits(site, islands))
    return (
      first +
      `import { wake } from ${text(runtime("client/wake"))};\nwake(${text(`tinynext:rest/${key}`)}, ${text(starts)});\n`
    );
  return [
    first + `import { start } from ${text(runtime("client/loader"))};`,
    site.dev ? `import ${text(runtime("client/forms"))};` : "",
    site.nested.has(key) ? `import ${text(runtime("client/nested"))};` : "",
    ...own.map((one, i) => `import { ${name(one).split(".")[0]} as C${i} } from ${from(one)};`),
    `start({ ${own.map((one, i) => `${text(one.id)}: ${name(one).replace(/^\w+/, "C" + i)}`).join(", ")} }`,
    lazy.length || Object.keys(starts).length ? `, { ${lazy.map(load).join(", ")} }` : "",
    Object.keys(starts).length ? `, ${text(starts)}` : "",
    ");\n",
  ].join("\n");
}

/** Whether no client component of a page's script has to start with the page. Its script then has only what fetches the rest. */
export function waits(site: Site, islands: string[]) {
  const catchers = site.catchers();
  const own = islands.filter((id) => !catchers.has(id));
  return !site.dev && own.length > 0 && own.every((id) => site.islands.get(id)?.start !== "load");
}

const devTags = `export function tagsFor(route, page) {
  const files = route.files.map((file) => "&f=" + encodeURIComponent(file)).join("");
  const islands = page.islands.join(",");
  return {
    head: '<link rel="stylesheet" href="/@tinynext/css?' + files + '" data-tinynext><script type="module" src="/@vite/client"></script>',
    foot: '<script type="module" src="/@tinynext/css?module' + files + '"></script><script type="module" src="/@id/__x00__virtual:tinynext/dev?i=' + islands + '"></script>',
  };
}`;

// What the server imports for each request, so an edit runs again only what it changed, as Vite recommends.
const ACCEPT = "\nimport.meta.hot?.accept();";

export const scriptKey = (site: Site, islands: string[]) => {
  if (!islands.length && !site.routes().instrumentation) return null;
  const sorted = [...islands].sort();
  const key = hash(sorted.join());
  site.scripts.set(key, sorted);
  return key;
};

/** Which dynamic routes have built files under the same paths. */
export function findShared(site: Site, files: string[]) {
  site.shared.clear();
  for (const route of site.routes().routes) {
    if (!route.keys.length || !site.dynamic?.has(route.file)) continue;
    const globs = toGlobs(route.path).map(globToRegExp);
    if (files.some((file) => globs.some((glob) => glob.test(file)))) site.shared.add(route.file);
  }
}
