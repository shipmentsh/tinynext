import fs from "node:fs";
import path from "node:path";

import { normalizePath } from "vite";
import type { Plugin, Rollup, ViteBuilder } from "vite";

import { toDocument } from "../document.js";
import type { Tags } from "../document.js";
import type { Listed, Prerendered } from "../server/app.js";
import { STYLES } from "./dev.js";
import { inParallel, makeImages, makesSizes } from "./images.js";
import { inNode, inWorkerd } from "./render.js";
import type { Renderer } from "./render.js";
import { report } from "./report.js";
import { filesOf, globToRegExp, toGlobs } from "./routes.js";
import type { RouteFile } from "./routes.js";
import type { Site } from "./site.js";
import { findShared, ids, scriptKey, waits } from "./virtual.js";
import { workerModules } from "./workers.js";

const INLINE = 4096;
const LIBRARY = /node_modules\/(?!\.)(?!(preact|preact-[\w-]+|tinynext)\/)(?!.*node_modules\/)/;
const BIG = 8000;
// The names any package could have are only looked for in an import.
const REACT_19 =
  /\b(use(Optimistic|ActionState|FormStatus)|ViewTransition|addTransitionType)\b|\bimport\b[^;"']*[{,]\s*(cache(Signal)?|requestFormReset|pre(load|init)(Module)?|preconnect|prefetchDNS)\b[^;"']*["']react(-dom)?["']/;
const CSS = /\.css$/;
const WAKE = /tinynext\/dist\/client\/wake\.js$/;
/** Where a script that waits names the rest of its page's script, until the build knows its files. */
const REST = /(["'`])tinynext:rest\/(\w+)\1/g;
/** What's only in a page for code with it. */
const USED = /\b(useParams|useId|onNavigate)\b/g;
/** A client component's serialized marker in HTML. */
const ISLAND_MARKER = /<!--\$[in]\d+(\[.*?\])-->/g;

type Built = Listed & { made: Prerendered };
type Page = Built & { made: Extract<Prerendered, { kind: "page" }> };

const isPage = (built: Built): built is Page => built.made.kind === "page";

export interface BuildResult {
  /** What the Worker answers, as run_worker_first has it. */
  workerPaths: string[];
  hasNotFound: boolean;
}

interface Options {
  /** The prerender Worker's config, from Cloudflare's plugin, and that plugin's options. */
  worker(): Record<string, unknown>;
  cloudflare: object;
  done(result: BuildResult): void;
}

export function build(site: Site, options: Options): Plugin {
  return {
    name: "tinynext:build",
    apply: "build",
    sharedDuringBuild: true,
    buildApp: (builder) => buildSite(site, builder, options),
    generateBundle: {
      order: "pre",
      handler(_, bundle) {
        const { name } = this.environment;
        if (name === site.renderer) {
          site.forgetReach();
          site.serverCss.clear();
          for (const id of this.getModuleIds()) {
            const { code, importedIds, dynamicallyImportedIds } = this.getModuleInfo(id)!;
            const isLibrary = LIBRARY.test(id);
            site.react19 ||= isLibrary && REACT_19.test(code ?? "");
            const isOwn = !(id.includes("/node_modules/") || site.isRuntime(id));
            if (isLibrary || isOwn)
              for (const [used] of code?.matchAll(USED) ?? []) site.uses.add(used);
            if (isOwn) site.lengths.set(site.rel(id), code?.length ?? 0);
            site.graph.set(
              site.rel(id),
              [...importedIds, ...dynamicallyImportedIds].map((one) => site.rel(one)),
            );
          }
          for (const one of Object.values(bundle))
            if (one.type === "chunk")
              for (const css of one.viteMetadata?.importedCss ?? []) {
                const modules = one.moduleIds
                  .map((id) => site.rel(id))
                  .filter((file) => STYLES.test(file));
                site.styles.set(css, modules);
                for (const file of modules) site.serverCss.add(file);
              }
        }
        if (name !== "client") return;
        fillRest(bundle);
        // Styles come from the server's build, except CSS imported only on the client (e.g. ssr: false).
        const clientOnlyCss = new Set<string>();
        for (const output of Object.values(bundle)) {
          if (output.type !== "chunk") continue;
          const ownCss = output.moduleIds
            .map((id) => site.rel(id))
            .filter((file) => STYLES.test(file) && !site.serverCss.has(file));
          if (ownCss.length)
            for (const css of output.viteMetadata?.importedCss ?? []) clientOnlyCss.add(css);
          else output.viteMetadata?.importedCss.clear();
        }
        for (const [file, output] of Object.entries(bundle)) {
          if (
            output.type === "asset"
              ? CSS.test(file) && !clientOnlyCss.has(file)
              : output.facadeModuleId === "\0" + ids.empty
          )
            delete bundle[file];
        }
      },
    },
  };
}

async function buildSite(site: Site, builder: ViteBuilder, options: Options) {
  const { routes, notFound } = site.routes();
  const routeOf = new Map(
    [...routes, ...(notFound ? [notFound] : [])].map((route) => [route.file, route]),
  );
  const { output, modules, built, middleware } = await renderServer(site, builder, options);
  const plan = planWorker(site, builder, built, routeOf);
  const scripts = chooseScripts(site, plan, routeOf);
  const chunks = await buildClient(site, builder, plan, scripts);
  const made = { output, modules, built, plan, scripts, chunks, routeOf, middleware };
  const cssOf = await writeSite(site, builder, made);
  const { pages, onRequest } = plan;
  const { logger } = builder.config;
  const paths = withoutRedundant([
    ...routes.filter(({ file }) => onRequest.has(file)).flatMap((route) => toGlobs(route.path)),
    ...(plan.live.size ? ["/_live"] : []),
    ...(site.resizes ? ["/_next/image"] : []),
    ...(site.actionFiles().size ? ["/_actions/*"] : []),
  ]);
  // Its sizes are printed, so it comes before those of the pages.
  if (site.server && !site.workers) {
    site.paths = paths.map((glob) => globToRegExp(glob).source);
    await builder.build(builder.environments.ssr!);
  }
  const catchers = site.catchers();
  const eagerOf = (script: string | null) => {
    const eager = (site.scripts.get(script ?? "") ?? [])
      .map((id) => site.islands.get(id)!)
      .filter(({ id, start }) => !start && !catchers.has(id));
    const files = new Set(eager.map(({ file, from }) => (from ? site.rel(from.file) : file)));
    return eager.length ? (module: string) => files.has(site.rel(module)) : null;
  };
  report(
    [
      ...pages.map((one) => ({
        path: routeOf.get(one.file)!.path,
        script: scripts.scriptOf.get(one) ?? null,
        eager: eagerOf(scripts.scriptOf.get(one) ?? null),
        css: cssOf(one.file),
      })),
      ...[...scripts.workerScripts].map(([file, script]) => ({
        path: routeOf.get(file)!.path,
        script,
        eager: eagerOf(script),
        css: cssOf(file),
      })),
    ],
    chunks,
    path.resolve(site.root, builder.environments.client!.config.build.outDir),
    logger,
    site.options.budget,
  );
  for (const { file, path: at, made } of built)
    if (made.kind === "dynamic")
      logger.info(
        made.keep
          ? `  ${at ?? routeOf.get(file)!.path} is made on request and kept for ${made.keep} s`
          : `  ${at ?? routeOf.get(file)!.path} is rendered on request: ${made.reads}`,
      );
    else if (made.kind === "page" && made.keep)
      logger.warn(`  ${at} has revalidate = ${made.keep}, which needs a server: it's built once.`);
  for (const { path: at, made } of pages)
    if (/<meta property="og:image" content="\/(?!\/)/.test(made.page.head))
      logger.warn(
        `  ${at} has a social image without a domain. Set metadataBase in the root layout.`,
      );

  const asked = withoutRedundant([...paths, ...(middleware?.globs ?? [])]);
  const fits =
    !site.workers || (asked.length <= MAX_RULES && asked.every((path) => path.length <= MAX_RULE));
  if (!fits)
    logger.info(
      "  The Worker answers every path but those of files, since Cloudflare can't take a rule for each of its own.",
    );
  if (site.server && !site.workers) {
    const { outDir } = builder.environments.ssr!.config.build;
    logger.info(`  Run it with: node ${normalizePath(path.join(outDir, "index.js"))}`);
  }
  const globs = fits ? asked : ["/*"];
  // Middleware may run for a file too.
  const runs = (middleware?.sources ?? []).map((source) => new RegExp(source));
  const files = plan.files.filter((file) => !runs.some((one) => one.test(file)));
  options.done({
    workerPaths: [...globs, ...exceptions(globs, files, site.assetsDir)],
    hasNotFound: !!notFound,
  });
}

type RouteOf = Map<string, RouteFile>;

/** Builds the server, and renders every path with it. */
async function renderServer(site: Site, builder: ViteBuilder, options: Options) {
  const server = builder.environments[site.renderer]!;
  const [{ output }] = asOutputs(await builder.build(server)) as [Rollup.RollupOutput];
  const main = output.find((chunk) => chunk.type === "chunk" && chunk.isEntry)!.fileName;
  const modules = site.workers ? workerModules(output) : {};
  const renderer = site.workers
    ? await inWorkerd(site, builder, main, modules, options.worker(), options.cloudflare)
    : await inNode(site, builder, main);
  let built: Built[];
  let middleware: Awaited<ReturnType<Renderer["middleware"]>>;
  try {
    built = await renderAll(renderer);
    middleware = await renderer.middleware();
  } finally {
    await renderer.close();
  }
  checkRendered(site, built);
  return { output, modules, built, middleware };
}

type Plan = ReturnType<typeof planWorker>;

/** What the Worker has to do, and which files are built. */
function planWorker(site: Site, builder: ViteBuilder, built: Built[], routeOf: RouteOf) {
  const pages = built.filter(isPage);
  if (!site.uses.has("useParams")) for (const { made } of pages) delete made.page.params;
  const live = new Set([
    ...pages.filter(({ made }) => made.page.live.length).map(({ file }) => file),
    ...built.filter(({ made }) => made.kind === "dynamic" && made.live).map(({ file }) => file),
  ]);
  const onRequest = new Set(
    built.filter(({ made }) => made.kind === "dynamic").map(({ file }) => file),
  );
  site.kept.clear();
  for (const { file, made } of built)
    if (made.kind === "dynamic" && made.keep) site.kept.set(file, made.keep);
  const dynamic = new Set([...live, ...onRequest]);
  site.dynamic = dynamic;
  const files = [
    ...built
      .filter(({ made }) => made.kind !== "dynamic" && made.kind !== "notFound")
      .map(({ path: at }) => at!),
    ...site.routes().statics.map((one) => one.path),
    ...publicFiles(builder),
    ...redirectsIn(builder.config.publicDir).filter((from) => !/[*:]/.test(from)),
  ];
  site.listed.clear();
  for (const { file, path: at, made } of built)
    if (at && made.kind !== "notFound" && routeOf.get(file)!.keys.length)
      site.listed.set(file, [...(site.listed.get(file) ?? []), at]);
  findShared(site, files);
  return { pages, live, onRequest, dynamic, files };
}

type Scripts = ReturnType<typeof chooseScripts>;

/** Each page has one script, with the client components it really rendered. */
function chooseScripts(site: Site, { pages, dynamic }: Plan, routeOf: RouteOf) {
  site.scripts.clear();
  const scriptOf = new Map(pages.map((page) => [page, scriptKey(site, page.made.page.islands)]));
  const workerScripts = new Map(
    [...dynamic]
      .filter((file) => routeOf.get(file)!.kind === "page")
      .map((file) => [file, scriptKey(site, islandsOf(site, routeOf.get(file)!))]),
  );
  site.lazy = findLazy(site);
  setFlags(site, pages);
  const resizing = [
    ...[...dynamic].flatMap((file) => filesOf(routeOf.get(file)!)),
    ...[...site.islands.values()].map(({ file }) => file),
  ].filter((file) => makesSizes(site) && hasImages(site, file));
  site.resizes = site.server && resizing.length > 0;
  return { scriptOf, workerScripts, resizing };
}

/** The browser's scripts. */
async function buildClient(site: Site, builder: ViteBuilder, { live }: Plan, scripts: Scripts) {
  const client = builder.environments.client!;
  const input: Record<string, string> = {};
  for (const [key, islands] of site.scripts) {
    input[`page-${key}`] = ids.page(key);
    if (waits(site, islands)) input[`rest-${key}`] = ids.rest(key);
  }
  for (const file of live) {
    const key = scripts.workerScripts.get(file);
    if (key) input[`part-${key}`] = ids.part(key);
  }
  if (live.size) input.live = ids.live;
  client.config.build.rolldownOptions.input = Object.keys(input).length
    ? input
    : { empty: ids.empty };
  // A page whose client components can wait loads this first, without Preact.
  if (Object.keys(input).some((name) => name.startsWith("rest-")))
    (client.config.build.rolldownOptions.output as Rollup.OutputOptions).codeSplitting = {
      groups: [{ name: "wake", test: WAKE, priority: 1 }, ...groupsOf(client)],
    };
  return asOutputs(await builder.build(client))
    .flatMap((one) => one.output)
    .filter((one) => one.type === "chunk");
}

interface Made {
  output: Rollup.RollupOutput["output"];
  modules: Record<string, unknown>;
  built: Built[];
  plan: Plan;
  scripts: Scripts;
  chunks: Rollup.OutputChunk[];
  routeOf: RouteOf;
}

/** Writes the pages, files and images, and the tags of the pages the Worker renders. */
async function writeSite(site: Site, builder: ViteBuilder, made: Made) {
  const { output, modules, built, plan, scripts, chunks, routeOf } = made;
  const { pages, live, onRequest } = plan;
  const { routes, statics } = site.routes();
  const { assetsDir } = site;
  const outDir = path.resolve(site.root, builder.environments.client!.config.build.outDir);
  const tagsOf = scriptTags(chunks);
  const cssOf = styleTags(site, output, outDir, routeOf);
  const fontsOf = fontTags(site, output);
  // What server components import, such as images.
  for (const one of output)
    if (
      one.type === "asset" &&
      !(one.fileName in modules || /\.(css|map)$|^\.vite\//.test(one.fileName))
    )
      write(outDir, one.fileName, one.source);
  for (const { file, path: at } of statics)
    write(outDir, at, fs.readFileSync(path.join(site.root, file)));

  const prefetch = speculation(routes, onRequest);
  const liveTag = live.size ? tagsOf("live").foot : "";
  const tagsFor = (file: string, key: string | null): Tags => {
    const script = key ? tagsOf(`page-${key}`) : { head: "", foot: "" };
    return { ...script, head: fontsOf(routeOf.get(file)!) + cssOf(file) + script.head + prefetch };
  };

  const documents = pages.map((page) => {
    const { page: rendered } = page.made;
    const { head, foot } = tagsFor(page.file, scripts.scriptOf.get(page) ?? null);
    const tags = { head, foot: foot + (rendered.live.length ? liveTag : "") };
    return toDocument(rendered, tags);
  });
  for (const { path: at = "", made } of built)
    if (made.kind === "file") write(outDir, decodePath(at), Buffer.from(made.body, "latin1"));
    else if (made.kind === "redirect") write(outDir, toFileName(at), redirectPage(made.to));
  const { resizing } = scripts;
  const sent = pages.flatMap(({ made }, i) =>
    made.page.islands.some((id) => resizing.includes(site.islands.get(id)!.file))
      ? sentPaths(documents[i]!)
      : [],
  );
  const every = new Set([...imagesIn(site, output, resizing), ...sent]);
  const withImages = await makeImages(documents, every, {
    site,
    outDir,
    assetsDir,
    cacheDir: builder.config.cacheDir,
    logger: builder.config.logger,
  });
  for (const [i, { path: at = "" }] of pages.entries())
    write(outDir, toFileName(at), withImages(documents[i]!));
  site.tags = {};
  for (const [file, key] of scripts.workerScripts) {
    const tags = tagsFor(file, key);
    const part =
      key && live.has(file) ? chunks.find((chunk) => chunk.name === `part-${key}`) : undefined;
    // A page that's kept is made as the build makes pages, with live parts fetched.
    const fetches = built.some(
      (one) => one.file === file && one.made.kind === "dynamic" && one.made.live,
    );
    site.tags[file] = {
      head: tags.head,
      foot: tags.foot + (fetches ? liveTag : ""),
      ...(part && { part: "/" + part.fileName }),
    };
  }
  writeHostFiles(outDir, builder.config.publicDir, built, assetsDir);
  return cssOf;
}

const asOutputs = (result: unknown) =>
  (Array.isArray(result) ? result : [result]) as Rollup.RollupOutput[];

/** Cloudflare refuses a rule another one covers. */
export function withoutRedundant(globs: string[]) {
  const all = [...new Set(globs.map((glob) => glob.replace(/\*+/g, "*")))];
  const wide = all
    .filter((glob) => glob.includes("*"))
    .map((glob) => ({ glob, pattern: globToRegExp(glob) }));
  return all.filter((one) => !wide.some(({ glob, pattern }) => glob !== one && pattern.test(one)));
}

/** Cloudflare takes 100 rules of 100 characters. Some are left for a Worker of the site's own. */
const MAX_RULES = 90;
const MAX_RULE = 100;

/** Built files under a path the Worker has, so they don't cost a request. */
function exceptions(globs: string[], files: string[], assetsDir: string) {
  const patterns = globs.map(globToRegExp);
  const covered = [`/${assetsDir}/*`, ...files].filter((file) =>
    patterns.some((pattern) => pattern.test(file)),
  );
  return withoutRedundant(covered)
    .map((file) => `!${file}`)
    .filter((rule) => rule.length <= MAX_RULE)
    .slice(0, MAX_RULES - globs.length);
}

/** Renders every page, 16 at a time. */
async function renderAll(renderer: Renderer) {
  const built: Built[] = [];
  await inParallel(await renderer.list(), 16, async (page) => {
    built.push({
      ...page,
      made: page.dynamic
        ? { kind: "dynamic", reads: page.dynamic }
        : await renderer.prerender(page),
    });
  });
  return built.sort((a, b) => ((a.path ?? a.file) < (b.path ?? b.file) ? -1 : 1));
}

function checkRendered(site: Site, built: Built[]) {
  const problems: string[] = [];
  for (const { made, path: at, file } of built) {
    if (made.kind === "error") problems.push(`${at ?? file} (${file}): ${made.message}`);
    if (site.server) continue;
    const reads =
      made.kind === "dynamic"
        ? made.reads
        : made.kind === "page" && made.page.live.length
          ? made.page.reads.join(", ")
          : null;
    if (reads)
      problems.push(
        `${at ?? file} (${file}): ${reads} needs a server. Use tinynext({ server: true }), or { workers: true } for Cloudflare Workers.`,
      );
  }
  if (problems.length) throw new Error(["tinynext: the build stopped.", ...problems].join("\n\n"));
}

/** Whether a file brings next/image. */
const hasImages = (site: Site, file: string) =>
  [...site.reach(file)].some((one) => one.endsWith("dist/next/image.js"));

/** Where the images are that these files bring. */
function imagesIn(site: Site, output: Rollup.RollupOutput["output"], files: string[]) {
  const reached = new Set<string>();
  for (const file of files) site.reach(file, reached);
  return output
    .filter(
      (one) => one.type === "asset" && one.originalFileNames.some((name) => reached.has(name)),
    )
    .map((one) => "/" + one.fileName);
}

const groupsOf = (client: ViteBuilder["environments"][string]) => {
  const { codeSplitting } = client.config.build.rolldownOptions.output as Rollup.OutputOptions;
  return (typeof codeSplitting === "object" && codeSplitting.groups) || [];
};

/** A script that waits gets the files of the rest of the page's script, with what those import. */
function fillRest(bundle: Rollup.OutputBundle) {
  const chunks = Object.values(bundle).filter((one) => one.type === "chunk");
  const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  for (const chunk of chunks)
    chunk.code = chunk.code.replace(REST, (_, __, key: string) => {
      const rest = chunks.find((one) => one.isEntry && one.name === `rest-${key}`)!;
      const files = new Set([rest.fileName]);
      for (const file of files) byFile.get(file)?.imports.forEach((one) => files.add(one));
      // Not what the page has loaded already, such as wake.
      const loaded = new Set([chunk.fileName, ...chunk.imports]);
      return JSON.stringify(
        [...files].filter((file) => !loaded.has(file)).map((file) => "/" + file),
      );
    });
}

/** Every client component a page could render. */
function islandsOf(site: Site, route: RouteFile) {
  const reached = new Set<string>();
  for (const file of filesOf(route)) site.reach(file, reached);
  return [...site.islands.values()].filter(({ file }) => reached.has(file)).map(({ id }) => id);
}

/** Whether a file brings a library, or something from next/dynamic. */
const hasLibrary = (site: Site, file: string) =>
  [...site.reach(file)].some((one) => one.endsWith("dist/next/dynamic.js") || LIBRARY.test(one));

/** Whether a file and what it brings is more code than it takes to fetch it on its own: about 2 KB, minified and gzipped. */
const isBig = (site: Site, file: string) =>
  [...site.reach(file)].reduce((sum, one) => sum + (site.lengths.get(one) ?? 0), 0) > BIG;

/** Client components that aren't in the page's script, but fetched by it. One that starts with the page is in it, and so is a small one that waits, since fetching it later takes another round trip. An error.tsx is fetched when one fails. */
function findLazy(site: Site) {
  const catchers = site.catchers();
  return new Set(
    [...site.islands.values()]
      .filter(
        ({ id, file, start }) =>
          catchers.has(id) ||
          (start !== "load" && (hasLibrary(site, file) || (!!start && isBig(site, file)))),
      )
      .map(({ id }) => id),
  );
}

/** Leaves out of the loader what no page sends to a client component. */
function setFlags(site: Site, pages: Page[]) {
  const dynamic = !!site.dynamic?.size;
  const sends = (what: string) =>
    dynamic || pages.some(({ made }) => made.page.html.includes(`{"${what}":`));
  const islands = [...site.islands.values()];
  site.flags = {
    SLOTS: sends("$c"),
    ACTIONS: sends("$a"),
    TYPES: sends("$t"),
    LAZY: site.lazy.size > 0 || islands.some(({ start }) => start === "use" || start === "visible"),
    NAVIGATE: site.uses.has("onNavigate"),
    CATCH: site.catchers().size > 0,
    IDS: site.uses.has("useId") || islands.some(({ file }) => hasLibrary(site, file)),
    FIELDS:
      dynamic || pages.some(({ made }) => /<(?:input|textarea|select)\b/i.test(made.page.html)),
    COMMANDS: dynamic || pages.some(({ made }) => /\scommandfor=/i.test(made.page.html)),
    VISIBLE: islands.some(({ start }) => start === "visible"),
    WAITS: islands.some(({ start }) => start !== "load"),
  };
}

/** A script as tags: in the page when it's small, with the files it needs fetched alongside. */
function scriptTags(chunks: Rollup.OutputChunk[]) {
  const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  return (name: string): Tags => {
    const entry = chunks.find((chunk) => chunk.isEntry && chunk.name === name)!;
    const needed = new Set<string>();
    const visit = (file: string) => {
      if (needed.has(file)) return;
      needed.add(file);
      byFile.get(file)?.imports.forEach(visit);
    };
    entry.imports.forEach(visit);
    const preload = [...needed]
      .map((file) => `<link rel="modulepreload" href="/${file}">`)
      .join("");
    if (entry.code.length >= INLINE)
      return {
        head: `${preload}<link rel="modulepreload" href="/${entry.fileName}">`,
        foot: `<script type="module" src="/${entry.fileName}"></script>`,
      };
    let code = entry.code.replace(/\n?\/\/# sourceMappingURL=.*\s*$/, "").trim();
    const dir = path.posix.dirname(entry.fileName);
    for (const file of [...entry.imports, ...entry.dynamicImports]) {
      const rel = path.posix.relative(dir, file);
      const local = rel.startsWith(".") ? rel : `./${rel}`;
      for (const quote of ['"', "'", "`"])
        code = code.replaceAll(`${quote}${local}${quote}`, `${quote}/${file}${quote}`);
    }
    return {
      head: preload,
      foot: `<script type="module">${code.replaceAll("</script", "<\\/script")}</script>`,
    };
  };
}

/** The styles of a page's files, from the server's build, in the order those import them. */
function styleTags(
  site: Site,
  output: Rollup.RollupOutput["output"],
  outDir: string,
  routes: Map<string, RouteFile>,
) {
  const styles = new Map<string, string>();
  for (const one of output)
    if (one.type === "asset" && CSS.test(one.fileName))
      styles.set(one.fileName, String(one.source).trim());
  const tag = memo((file: string) => {
    const css = styles.get(file)!;
    if (css.length < INLINE && !css.includes("</style")) return `<style>${css}</style>`;
    write(outDir, file, css);
    return `<link rel="stylesheet" href="/${file}">`;
  });
  return memo((file: string) => {
    const reached = new Set<string>();
    for (const one of filesOf(routes.get(file)!)) site.reach(one, reached);
    const order = [...reached];
    /** Where its first is imported. With Vite's `cssCodeSplit: false`, one file has them all. */
    const place = (css: string) =>
      Math.min(
        ...(site.styles.get(css)?.filter((one) => reached.has(one)) ?? [order[0]!]).map((one) =>
          order.indexOf(one),
        ),
      );
    return [...styles.keys()]
      .map((css) => [place(css), css] as const)
      .filter(([at]) => at < Infinity)
      .sort(([a], [b]) => a - b)
      .map(([, css]) => tag(css))
      .join("");
  });
}

/** Fetches a page's fonts before its styles ask for them. */
function fontTags(site: Site, output: Rollup.RollupOutput["output"]) {
  const built = new Map<string, string>();
  for (const one of output)
    if (one.type === "asset")
      for (const name of one.originalFileNames) built.set(name, one.fileName);
  return memo((route: RouteFile) => {
    const reached = new Set<string>();
    for (const file of filesOf(route)) site.reach(file, reached);
    const fonts = [...site.fonts].flatMap(([css, files]) => (reached.has(css) ? files : []));
    return [...new Set(fonts.flatMap((font) => built.get(font) ?? []))]
      .map((file) => {
        const type = file.split(".").at(-1);
        return `<link rel="preload" href="/${file}" as="font" type="font/${type}" crossorigin>`;
      })
      .join("");
  });
}

/** Extracts path strings starting with `/` from serialized island props in HTML. */
function sentPaths(html: string) {
  const paths: string[] = [];
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      if (value.startsWith("/") && !/\s/.test(value)) paths.push(value);
    } else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  for (const [, raw] of html.matchAll(ISLAND_MARKER)) {
    try {
      visit((JSON.parse(raw!) as [string, unknown])[1]);
    } catch {}
  }
  return paths;
}

/** Fetches a page when someone is about to open it. The browser does the work. */
function speculation(routes: RouteFile[], onRequest: Set<string>) {
  const pages = routes.filter(({ kind }) => kind === "page");
  // A site of one page has nowhere to go, unless its page has many paths.
  if (pages.length < 2 && !pages[0]?.keys.length) return "";
  const skipGlobs = routes
    .filter(({ kind, file }) => kind === "route" || onRequest.has(file))
    .flatMap(({ path: at }) => toGlobs(at));
  const skip = withoutRedundant(skipGlobs).map((glob) => ({ not: { href_matches: glob } }));
  const where = {
    and: [
      { href_matches: "/*" },
      ...skip,
      { not: { selector_matches: "[data-no-prefetch],[download],[rel~=nofollow]" } },
    ],
  };
  const rules = {
    prefetch: [{ where, eagerness: "moderate" }],
    prerender: [{ where, eagerness: "conservative" }],
  };
  return `<script type="speculationrules">${JSON.stringify(rules)}</script>`;
}

/** What `make` gave for each key, as the pages of one route share it. */
function memo<K, V>(make: (key: K) => V) {
  const made = new Map<K, V>();
  return (key: K) => {
    if (!made.has(key)) made.set(key, make(key));
    return made.get(key)!;
  };
}

const toFileName = (at: string) => (at === "/" ? "index.html" : `${decodePath(at)}.html`);

/** Hosts decode the whole path before they look for its file. */
const decodePath = (at: string) =>
  at
    .split("/")
    .map((part) => {
      const text = decodeURIComponent(part);
      // Each one names a file in the output, which a param mustn't climb out of.
      if (/[/\\]/.test(text) || text === "." || text === "..")
        throw new Error(`tinynext: ${at} has "/", "\\", "." or ".." as or in one of its params.`);
      return text;
    })
    .join("/");

function write(outDir: string, name: string, content: string | Uint8Array) {
  const file = path.join(outDir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function redirectPage(to: string) {
  const url = to.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return `<!doctype html><meta charset="utf-8"><title>Redirecting</title><meta name="robots" content="noindex"><link rel="canonical" href="${url}"><meta http-equiv="refresh" content="0;url=${url}"><a href="${url}">${url}</a>`;
}

/** `_headers` and `_redirects`, which Cloudflare and others read. The site's own come first. */
function writeHostFiles(outDir: string, publicDir: string, built: Built[], assetsDir: string) {
  const add = (name: string, parts: string[]) => {
    const file = path.join(publicDir, name);
    const own = publicDir && fs.existsSync(file) ? [fs.readFileSync(file, "utf8").trimEnd()] : [];
    if (parts.length) write(outDir, name, [...own, ...parts].join("\n\n") + "\n");
  };
  add("_headers", [
    `/${assetsDir}/*\n  Cache-Control: public, max-age=31536000, immutable`,
    ...built.flatMap(({ made, path: at }) =>
      made.kind === "file" && Object.keys(made.headers).length
        ? [[at, ...Object.entries(made.headers).map((one) => "  " + one.join(": "))].join("\n")]
        : [],
    ),
  ]);
  const redirects = built.flatMap(({ made, path: at }) =>
    made.kind === "redirect" ? [`${at} ${made.to} ${made.status}`] : [],
  );
  add("_redirects", redirects.length ? [redirects.join("\n")] : []);
}

/** The paths that a folder's `_redirects` has rules for. */
function redirectsIn(dir: string) {
  const file = path.join(dir, "_redirects");
  if (!dir || !fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.trim().split(/\s+/)[0]!)
    .filter((from) => from.startsWith("/"));
}

function publicFiles(builder: ViteBuilder) {
  const { publicDir } = builder.config;
  if (!publicDir || !fs.existsSync(publicDir)) return [];
  return fs
    .readdirSync(publicDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map(
      (entry) =>
        "/" +
        path.relative(publicDir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"),
    );
}
