import fs from "node:fs";

import type { Plugin, PluginOption, Rollup } from "vite";

import { withoutRedundant, type BuildResult } from "./build.js";
import { makesSizes } from "./images.js";
import { cloudflareOutput } from "./render.js";
import type { Site } from "./site.js";
import { ids } from "./virtual.js";

type Config = Record<string, any>;

/** The files a Worker imports as they are, with the type Cloudflare gives them. */
const MODULES: Record<string, string> = {
  wasm: "wasm",
  bin: "data",
  txt: "text",
  html: "text",
  sql: "text",
};

/** Those in its bundle. One imported for its URL is for the browser. */
export function workerModules(output: Rollup.RollupOutput["output"]) {
  const urls = new Set(
    output.flatMap((one) =>
      one.type === "chunk" ? [...(one.viteMetadata?.importedAssets ?? [])] : [],
    ),
  );
  const modules: Record<string, { type: string }> = {};
  for (const { type: kind, fileName } of output) {
    const type = MODULES[fileName.split(".").at(-1)!];
    if (kind === "asset" && type && !urls.has(fileName)) modules[fileName] = { type };
  }
  return modules;
}

/** What another plugin says about the Worker, in its `api.tinynext.workers`: options of Cloudflare's plugin. */
type Configure = (config: Config) => Config;

interface Provider {
  api?: { tinynext?: { workers?: Config } };
}

export interface Workers {
  plugins: PluginOption[];
  options: object;
  /** Takes what the site's other plugins say about the Worker. */
  take(plugins: PluginOption[]): Promise<void>;
  /** The prerender Worker's config, once Cloudflare's plugin has read the site's. */
  worker(): Config;
  done(result: BuildResult): void;
}

/** Cloudflare's plugin, told which Worker the site has. */
export function workers(site: Site): Workers {
  const user: Config =
    typeof site.options.workers === "object" ? { ...(site.options.workers as Config) } : {};
  const own: Config = { ...user };
  const ours: Config = {};
  let prerender: Config = {};
  let hasImages = false;
  let hasEntry = false;
  let result: BuildResult | null = null;

  async function load(): Promise<Plugin[]> {
    const { cloudflare } = await import("@cloudflare/vite-plugin").catch((cause: unknown) => {
      throw new Error(
        "tinynext({ workers: true }) needs @cloudflare/vite-plugin. Install it first.",
        { cause },
      );
    });
    const configure = (config: Config) => {
      const loaded = (own.config as Configure | undefined)?.(config) ?? config;
      const { worker } = loaded;
      hasImages = !!worker.env?.IMAGES;
      hasEntry = !!worker.entrypoint;
      return {
        ...loaded,
        worker: {
          ...worker,
          entrypoint: worker.entrypoint ?? ids.worker,
          env: {
            ...(!site.dev && makesSizes(site) && { IMAGES: { type: "images" } }),
            ...worker.env,
            ASSETS: { type: "assets" },
          },
          compatibilityFlags: [...new Set([...(worker.compatibilityFlags ?? []), "nodejs_als"])],
        },
      };
    };
    // The plugin reads them once Vite asks for its config.
    Object.assign(ours, own, {
      config: configure,
      assetsOnly: () => !!result && !hasEntry && !result.workerPaths.length,
      prerenderWorker: {
        viteEnvironment: { name: "prerender" },
        config({ entryWorkerConfig }: { entryWorkerConfig: Config }) {
          const {
            assets: _,
            exports: _exports,
            triggers: _triggers,
            env,
            ...rest
          } = entryWorkerConfig;
          prerender = {
            ...rest,
            // Not those to the site's own Worker, which isn't there to bind to.
            env: Object.fromEntries(
              Object.entries(env as Record<string, Config>).filter(
                ([name, { worker }]) =>
                  !(name === "ASSETS" || (name === "IMAGES" && !hasImages) || worker === rest.name),
              ),
            ),
            name: `${rest.name}-prerender`,
            entrypoint: ids.prerender,
          };
          return prerender;
        },
      },
    });
    return cloudflare(ours as never) as unknown as Plugin[];
  }

  return {
    plugins: [
      load(),
      afterWorkers(site, () => ({ made: result, keepsImages: hasImages || site.resizes })),
    ],
    options: own,
    async take(plugins) {
      const given = (await flat(plugins)).flatMap(
        (plugin) => (plugin as Provider).api?.tinynext?.workers ?? [],
      );
      // What the site says itself wins, and its config function runs after theirs.
      const { config: _, ...options } = Object.assign({}, ...given, user) as Config;
      const configs = [...given, user].flatMap(({ config }) => config ?? []) as Configure[];
      Object.assign(own, options, {
        config: (config: Config) => configs.reduce((done, change) => change(done) ?? done, config),
      });
      Object.assign(ours, options);
    },
    worker: () => prerender,
    done: (made) => void (result = made),
  };
}

/** The paths the site's own Worker takes, before the pages' own. */
function workerFirst({ runWorkerFirst = [] }: Config = {}, made: string[]) {
  return Array.isArray(runWorkerFirst)
    ? withoutRedundant([...runWorkerFirst, ...made])
    : runWorkerFirst;
}

/** A site's plugins, as Vite flattens them. */
async function flat(plugins: PluginOption[]): Promise<Plugin[]> {
  const all: Plugin[] = [];
  for (const each of plugins) {
    const one = await each;
    if (Array.isArray(one)) all.push(...(await flat(one)));
    else if (one) all.push(one);
  }
  return all;
}

/** Writes what's only known once the pages are rendered into the plugin's output. Comes after it. */
function afterWorkers(
  site: Site,
  result: () => { made: BuildResult | null; keepsImages: boolean },
): Plugin {
  return {
    name: "tinynext:workers",
    apply: "build",
    sharedDuringBuild: true,
    buildApp: {
      order: "post",
      async handler() {
        const { made, keepsImages } = result();
        if (!made) return;
        const output = await cloudflareOutput(site.root);
        const { workers } = await output.readBuildOutput(site.root);
        const worker = workers.default!;
        const { manifest, ...config } = worker.config;
        if (!keepsImages) delete (config.env as Config | undefined)?.IMAGES;
        const first = workerFirst(config.assets as Config, made.workerPaths);
        await output.writeWorkerConfig({
          root: site.root,
          config: {
            ...config,
            assets: {
              ...(config.assets as object),
              htmlHandling: "drop-trailing-slash",
              notFoundHandling: made.hasNotFound ? "404-page" : "none",
              // Cloudflare refuses an empty list.
              ...(worker.bundleDir &&
                (!Array.isArray(first) || first.length) && { runWorkerFirst: first }),
            },
          },
          manifest,
        });
        fs.rmSync(output.getWorkerDir(site.root, "prerender"), { recursive: true, force: true });
      },
    },
  };
}
