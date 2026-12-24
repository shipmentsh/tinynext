import path from "node:path";

import preact from "@preact/preset-vite";
import { defaultServerConditions, loadEnv, normalizePath, resolveConfig } from "vite";
import type { Plugin, PluginOption, UserConfig } from "vite";

import { build } from "./build.js";
import { rewrites } from "./compat.js";
import { previewNode, reloads, serveCss, serveNode, shared, unresolved } from "./dev.js";
import { directives } from "./directives.js";
import { fonts } from "./fonts.js";
import { images } from "./images.js";
import { inline } from "./inline.js";
import { jsx } from "./jsx.js";
import { mdx } from "./mdx.js";
import { packages } from "./packages.js";
import { pathAliases } from "./paths.js";
import { findAppDir } from "./routes.js";
import { Site, runtime } from "./site.js";
import type { Options } from "./site.js";
import { directiveOf } from "./sources.js";
import { ids, loadVirtual } from "./virtual.js";
import { workers } from "./workers.js";

export type { Options } from "./site.js";

const NEXT = new Set([
  "cache",
  "dynamic",
  "error",
  "font/google",
  "font/local",
  "form",
  "headers",
  "image",
  "link",
  "navigation",
  "og",
  "root-params",
  "script",
  "server",
]);
/** Those with a version of their own in the browser. */
const BROWSER = new Set(["dynamic", "image", "navigation", "script"]);
const SERVER_ONLY = new Set(["cache", "headers", "og", "root-params", "server"]);

/** What packages import too, and isn't bundled with them in dev. */
const OURS = [
  "react",
  "react-dom",
  "react-dom/client",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "tinynext",
  "next",
  ...[...NEXT].flatMap((name) => [`next/${name}`, `next/${name}.js`]),
  "server-only",
  "client-only",
];

const PREACT = [
  "preact",
  "preact/hooks",
  "preact/compat",
  "preact/compat/client",
  "preact/jsx-runtime",
  "preact/jsx-dev-runtime",
];

/** The browsers a site's styles are for. They come from the server's build, which has others. */
async function cssTarget({ build }: UserConfig) {
  const options = { target: build?.target, cssTarget: build?.cssTarget };
  return (await resolveConfig({ configFile: false, build: options }, "build")).build.cssTarget;
}

/** What this process has from a site's .env files. */
const fromFiles = new Map<string, string>();

/** Next.js App Router files on Preact: static pages, with a server or Cloudflare Workers as an option. */
export default function tinynext(options: Options = {}): PluginOption[] {
  const site = new Site(options);
  const worker = site.workers ? workers(site) : null;
  const clientOnly = new Set<string>();

  /** A file of app/ that's at a path as it is, such as icon.svg. */
  function findStatic(url: string) {
    const at = url.split("?")[0]!;
    if (!/\.(ico|svg|png|jpe?g|gif|txt|xml|json|webmanifest)$/.test(at)) return;
    return site.routes().statics.find((one) => encodeURI(one.path) === at);
  }

  const core: Plugin = {
    name: "tinynext",
    enforce: "pre",
    sharedDuringBuild: true,
    async config(user, { command, isPreview, mode }) {
      site.root = path.resolve(user.root ?? ".");
      site.dev = command === "serve";
      await worker?.take(user.plugins ?? []);
      if ((user.base ?? "/") !== "/")
        throw new Error("tinynext: a base isn't supported. Put the pages in a folder of app/.");
      // Vite starts again when one changes.
      for (const [name, value] of fromFiles)
        if (process.env[name] === value) delete process.env[name];
      fromFiles.clear();
      const env =
        user.envDir === false ? {} : loadEnv(mode, path.resolve(site.root, user.envDir ?? "."), "");
      // With Workers, secrets are bindings and Cloudflare's plugin reads them.
      if (!site.workers)
        for (const name in env)
          if (!(name in process.env)) fromFiles.set(name, (process.env[name] = env[name]!));
      const serving = command === "serve" && !isPreview;
      const entries = serving ? site.entries() : [];
      // What a package has for server code here, which renders client components too.
      const resolve = {
        conditions: ["tinynext", ...(site.workers ? [] : defaultServerConditions)],
      };
      site.outDir = user.build?.outDir ?? "dist";
      const { outDir } = site;
      const onNode = site.server && !site.workers;
      const targetCss = command === "build" ? await cssTarget(user) : undefined;
      const ssr = {
        resolve,
        ...(serving && {
          optimizeDeps: {
            noDiscovery: false,
            ...shared(OURS),
            entries: ["app/**/*.{ts,tsx,js,jsx}", "src/app/**/*.{ts,tsx,js,jsx}"],
            include: [
              ...PREACT,
              "preact/devtools",
              "tinynext > preact-render-to-string",
              // Found later, it would be bundled again, with a second Preact.
              ...(site.workers ? ["tinynext > takumi-js"] : []),
            ],
          },
        }),
      };
      // Those with binaries can't be in the server's code, so a site lists them here.
      const external = [user.ssr?.external, user.environments?.ssr?.resolve?.external]
        .flat()
        .filter((one) => typeof one === "string");
      const inNode = { resolve: { ...resolve, external, noExternal: true as const } };
      /** Renders the pages while building. */
      const renderer = {
        ...inNode,
        build: {
          outDir: ".tinynext",
          emitAssets: true,
          copyPublicDir: false,
          ...(targetCss !== undefined && { cssTarget: targetCss }),
          rolldownOptions: {
            input: { index: ids.app },
            // A second build in this process imports its own.
            output: { entryFileNames: "[name]-[hash].js" },
          },
        },
      };
      /** What's deployed. */
      const deployed = {
        ...inNode,
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        build: {
          outDir: path.join(outDir, "server"),
          copyPublicDir: false,
          target: "node24",
          rolldownOptions: {
            input: { index: ids.server, handler: ids.handler },
            output: { entryFileNames: "[name].js" },
          },
        },
      };
      return {
        appType: isPreview && !site.server ? "mpa" : "custom",
        builder: {},
        resolve: { dedupe: ["preact"], tsconfigPaths: true, alias: await pathAliases(site.root) },
        optimizeDeps: shared(OURS),
        build: { modulePreload: { polyfill: false } },
        define: Object.fromEntries(
          Object.entries(env)
            .filter(([name]) => name.startsWith("NEXT_PUBLIC_"))
            .map(([name, value]) => [`process.env.${name}`, JSON.stringify(value)]),
        ),
        environments: {
          ssr: site.workers
            ? ssr
            : { ...ssr, ...(onNode && command === "build" ? deployed : renderer) },
          ...(onNode && command === "build" && { prerender: renderer }),
          ...(site.workers &&
            command === "build" && {
              prerender: { resolve, build: { emitAssets: true, cssTarget: targetCss } },
            }),
          client: {
            build: {
              ...(onNode && { outDir: path.join(outDir, "client") }),
              rolldownOptions: {
                input: ids.empty,
                preserveEntrySignatures: "allow-extension" as const,
                output: {
                  codeSplitting: {
                    groups: [
                      {
                        name: "runtime",
                        priority: 1,
                        test: /node_modules\/preact\/(dist|hooks)\/|tinynext\/dist\/client\/(loader|wake|jsx)\.js|preact-root-fragment/,
                      },
                    ],
                  },
                },
              },
            },
            ...(serving && {
              optimizeDeps: {
                // They're globs, and folders such as (site) and [slug] aren't.
                entries: entries.map((file) => file.replace(/[[\](){}!*?+@]/g, "\\$&")),
                include: [
                  ...PREACT,
                  "preact/debug",
                  "tinynext > preact-iso/lazy",
                  "tinynext > preact-root-fragment",
                ],
              },
            }),
          },
        },
      };
    },
    configResolved(resolved) {
      site.root = resolved.root;
      site.publicDir = resolved.publicDir;
      const { outDir, assetsDir } = resolved.environments.client!.build;
      site.assetsDir = assetsDir;
      // With a server, the files are in a folder of it.
      if (!site.server || site.workers) site.outDir = outDir;
      if (!site.dev) site.routes(true);
    },
    resolveId: {
      filter: {
        id: /^(virtual:tinynext\/|next\/|(server|client)-only$|preact\/(compat|jsx-runtime)$|takumi-js$|sharp$)/,
      },
      handler(id, importer) {
        const server = site.isServer(this.environment.name);
        // They find their own binaries. What's deployed has another node_modules, with tinynext in it.
        if (id === "takumi-js" || id === "sharp") {
          if (site.workers || !server) return;
          const own = id === "takumi-js" || site.isRuntime(importer ?? "");
          if (!own) return { id, external: true };
          return site.server && !site.dev && this.environment.name === "ssr"
            ? { id: `tinynext/${id}`, external: true }
            : { id: import.meta.resolve(id), external: "absolute" };
        }
        const name = id.startsWith("next/") ? id.slice(5).replace(/\.js$/, "") : null;
        if (site.dev && id.startsWith(ids.library(""))) {
          const source = id.slice(ids.library("").length);
          const island = [...site.islands.values()].find((one) => one.source === source);
          return this.resolve(source, island!.importer, { skipSelf: true });
        }
        if (id.startsWith("virtual:tinynext/")) return "\0" + id;
        if (name !== null) {
          if (!NEXT.has(name))
            this.error(
              `${importer ? site.rel(importer) : "A file"} imports ${id}, which tinynext doesn't have.`,
            );
          if (!server && SERVER_ONLY.has(name))
            this.error(
              `${site.rel(importer ?? "")} runs in the browser, so it can't import ${id}.`,
            );
          // Their calls are compiled, so it's only what Vite looks through that still has them.
          if (name.startsWith("font/")) return { id, external: true };
          if (name === "root-params") return "\0" + ids.params;
          return runtime(!server && BROWSER.has(name) ? `client/next/${name}` : `next/${name}`);
        }
        if (id === "server-only" || id === "client-only") {
          if (server && id === "client-only") clientOnly.add(importer!);
          if (!server && id === "server-only")
            this.error(`${site.rel(importer!)} imports ${id}, and it's used in the browser.`);
          return "\0" + ids.empty;
        }
        if (id === "preact/jsx-runtime" && !server && !site.dev) return runtime("client/jsx");
        // What the preset makes of `react`.
        if (
          id === "preact/compat" &&
          importer &&
          !site.isRuntime(importer) &&
          !importer.includes("/node_modules/preact/")
        ) {
          const own = !importer.includes("/node_modules/");
          if (server) return runtime(own ? "server/react" : "server/compat");
          if (own) return { id: runtime("client/react"), moduleSideEffects: false };
          return runtime(site.dev || site.react19 ? "client/compat" : "client/compat18");
        }
        return;
      },
    },
    load: {
      filter: { id: /^\0virtual:tinynext\// },
      handler(id) {
        return loadVirtual(site, id, this.environment.name);
      },
    },
    buildEnd(error) {
      if (error || !site.isServer(this.environment.name)) return;
      const isClient = (id: string) =>
        path.isAbsolute(id) && directiveOf(id.split("?")[0]!) === "client";
      for (const file of clientOnly) {
        // Client components render on the server too, so it's only what they don't import.
        const above = new Set([file].filter((id) => !isClient(id)));
        for (const id of above) {
          const info = this.getModuleInfo(id);
          if (info?.isEntry)
            this.error(`${site.rel(file)} imports client-only, and it's used on the server.`);
          for (const importer of [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])])
            if (!isClient(importer)) above.add(importer);
        }
      }
    },
    configureServer(server) {
      serveCss(server);
      server.middlewares.use((request, _, next) => {
        const found = findStatic(request.url!);
        if (found) request.url = "/" + encodeURI(found.file);
        next();
      });
      if (!site.workers) return () => serveNode(server);
      return;
    },
    async configurePreviewServer(server) {
      if (site.server && !site.workers)
        await previewNode(server, path.resolve(site.root, site.outDir));
    },
    hotUpdate({ type, file, modules, server }) {
      const { name, moduleGraph } = this.environment;
      // As Vite's guide does: the server's code updates itself, and the page reloads.
      const reload = () => server.environments.client.hot.send({ type: "full-reload" });
      // `serveCss` reads these, which nothing imports, and Vite would reload the page for them.
      if (name === "client")
        return modules.filter(({ url, importers }) => importers.size || !url.endsWith("?direct"));
      if (name !== "ssr") return;
      // Routes read the alt text of images, and whether code lists its images or sitemaps, besides which files there are.
      const isNew =
        type !== "update" ||
        file.endsWith(".alt.txt") ||
        /\/((apple-)?icon|opengraph-image|twitter-image)\d*\.[jt]sx?$|\/sitemap\.[jt]sx?$/.test(
          file,
        );
      if (isNew) site.forgetRoutes();
      const inApp = file.startsWith(`${normalizePath(findAppDir(site.root))}/`);
      const isCode = /\.([jt]sx?|mdx)$/.test(file);
      if (isCode ? site.forgetSources() || isNew : isNew && inApp) {
        reload();
        const ours = ["app", "env"].map((id) =>
          moduleGraph.getModuleById(`\0virtual:tinynext/${id}`),
        );
        return [...modules, ...ours.filter((one) => !!one)];
      }
      if (reloads(site, modules)) reload();
      return;
    },
  };

  // Vite looking for the browser's dependencies. Server actions stay on the server.
  const scan: Plugin = {
    name: "tinynext:scan",
    apply: "serve",
    enforce: "pre",
    applyToEnvironment: ({ name }) => name === "client",
    resolveId: {
      filter: { id: /^([./@~#]|next\/)/ },
      async handler(id, importer, options) {
        if (!(options as { scan?: boolean }).scan || !importer) return;
        if (SERVER_ONLY.has(id.replace(/^next\/|\.js$/g, ""))) return { id, external: true };
        const found =
          !id.startsWith("next/") && (await this.resolve(id, importer, { skipSelf: true }));
        const file = found && found.id.split("?")[0]!;
        return file && path.isAbsolute(file) && directiveOf(file) === "server"
          ? { id, external: true }
          : undefined;
      },
    },
  };

  // Vite's preload helper is 1 KB on each page that fetches code later. Ours is what tinynext needs.
  const preload: Plugin = {
    name: "tinynext:preload",
    apply: "build",
    enforce: "pre",
    applyToEnvironment: ({ name }) => name === "client",
    load: {
      filter: { id: /^\0vite\/preload-helper\.js$/ },
      handler: () =>
        `export { preload as __vitePreload } from ${JSON.stringify(runtime("client/preload"))};`,
    },
  };

  return [
    scan,
    preload,
    core,
    unresolved(),
    mdx(site),
    images(site),
    inline(site),
    fonts(site),
    rewrites(),
    jsx(),
    packages(site),
    directives(site),
    preact(),
    build(site, {
      worker: () => worker!.worker(),
      cloudflare: worker?.options ?? {},
      done: (result) => worker?.done(result),
    }),
    ...(worker?.plugins ?? []),
  ];
}
