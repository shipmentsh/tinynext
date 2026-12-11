import fs from "node:fs";
import { findPackageJSON } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { ViteBuilder } from "vite";

import type { App, Listed, Prerendered } from "../server/app.js";
import type { Site } from "./site.js";

/** Asks the built server code for pages. */
export interface Renderer {
  list(): Promise<Listed[]>;
  /** Where middleware may run: globs for Cloudflare, and RegExps. */
  middleware(): Promise<{ globs: string[]; sources: string[] } | null>;
  prerender(page: Listed): Promise<Prerendered>;
  close(): Promise<void>;
}

/** Runs the server code in this process. */
export async function inNode(site: Site, builder: ViteBuilder, main: string): Promise<Renderer> {
  const file = path.resolve(
    site.root,
    builder.environments[site.renderer]!.config.build.outDir,
    main,
  );
  const { default: app } = (await import(pathToFileURL(file).href)) as {
    default: App;
  };
  return {
    list: () => app.list(),
    middleware: () => app.middleware(),
    prerender: (page) => app.prerender(page),
    close: async () => {},
  };
}

// Cloudflare's own packages, as its plugin has them. It's an optional peer, so they aren't ours.
interface BuildOutput {
  readBuildOutput(root: string): Promise<{
    workers: Record<
      string,
      { bundleDir?: string; config: Record<string, unknown> & { manifest?: unknown } }
    >;
  }>;
  writeWorkerConfig(options: object): Promise<void>;
  writeRootConfig(options: object): Promise<void>;
  getWorkerDir(root: string, name: string): string;
}

type Entry = string | { import: string };

export async function cloudflareOutput(root: string) {
  const plugin = findPackageJSON("@cloudflare/vite-plugin", path.join(root, "package.json"))!;
  const own = findPackageJSON("@cloudflare/build-output-utils", fs.realpathSync(plugin))!;
  const { exports } = JSON.parse(fs.readFileSync(own, "utf8")) as { exports: { ".": Entry } };
  const entry = exports["."];
  const file = path.join(path.dirname(own), typeof entry === "string" ? entry : entry.import);
  return (await import(pathToFileURL(file).href)) as BuildOutput;
}

/** Runs the server code in workerd, with the site's bindings, through Cloudflare's plugin. */
export async function inWorkerd(
  site: Site,
  builder: ViteBuilder,
  mainModule: string,
  modules: Record<string, { type: string }>,
  worker: Record<string, unknown>,
  options: object,
): Promise<Renderer> {
  const { root } = site;
  const { mode } = builder.config;
  const output = await cloudflareOutput(root);
  const { cloudflare } = await import("@cloudflare/vite-plugin");
  const { preview } = await import("vite");
  const { name, compatibilityDate } = worker;
  await output.writeWorkerConfig({
    root,
    directoryName: "prerender",
    config: worker,
    manifest: { type: "partial", mainModule, modules },
  });
  // The plugin needs an entry Worker. It writes the real one once this build is done.
  await output.writeWorkerConfig({
    root,
    directoryName: "default",
    config: { name: `${String(name)}-entry`, compatibilityDate },
  });
  fs.mkdirSync(path.resolve(root, builder.environments.client!.config.build.outDir), {
    recursive: true,
  });
  await output.writeRootConfig({ root, buildContext: { isPreview: false, mode } });

  // The stand-in entry mustn't outlive the build.
  const forgetEntry = () =>
    fs.rmSync(path.join(output.getWorkerDir(root, "default"), "worker.config.json"), {
      force: true,
    });
  const server = await preview({
    root,
    mode,
    configFile: false,
    logLevel: "error",
    appType: "custom",
    preview: { host: "127.0.0.1", port: 0, open: false },
    // No debugger, so builds side by side don't want the same port.
    plugins: [cloudflare({ ...options, config: undefined, inspectorPort: false })],
  }).catch((error: unknown) => {
    forgetEntry();
    throw error;
  });
  const address = server.httpServer.address();
  if (!address || typeof address === "string") {
    await server.close();
    forgetEntry();
    throw new Error("tinynext: workerd didn't start");
  }

  const ask = async <T>(asked: object): Promise<T> => {
    const response = await fetch(`http://127.0.0.1:${address.port}/`, {
      method: "POST",
      body: JSON.stringify(asked),
    });
    const body = await response.text();
    if (!response.ok)
      throw new Error(`tinynext: workerd answered ${response.status}: ${body.slice(0, 400)}`);
    return JSON.parse(body) as T;
  };
  return {
    list: () => ask<Listed[]>({}),
    middleware: () => ask({ middleware: true }),
    prerender: (page) => ask<Prerendered>(page),
    async close() {
      await server.close();
      forgetEntry();
    },
  };
}
