import fs from "node:fs";
import path from "node:path";

import { createBuilder } from "vite";
import type { BuildEnvironmentOptions, Plugin } from "vite";

import tinynext from "../dist/plugin/index.js";

process.env.NODE_ENV = "production";

const LAYOUT = `export default function Layout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}`;

const made = path.join(import.meta.dirname, "made");
fs.mkdirSync(made, { recursive: true });
const root = fs.mkdtempSync(made + "/");
let count = 0;

type Files = Record<string, string | Uint8Array>;

/** A folder with these files in it. */
export function write(files: Files) {
  const dir = path.join(root, String(count++));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return dir;
}

export const clear = () => fs.rmSync(root, { recursive: true, force: true });

/** Builds a site with these files, and a root layout unless it has its own. */
export async function build(
  files: Files,
  options: Parameters<typeof tinynext>[0] = {},
  config: BuildEnvironmentOptions = {},
  plugins: Plugin[] = [],
) {
  const own = Object.keys(files).some((name) => name.endsWith("/layout.tsx"));
  const dir = write(own ? files : { "app/layout.tsx": LAYOUT, ...files });
  const builder = await createBuilder(
    {
      root: dir,
      cacheDir: path.join(dir, "node_modules/.vite"),
      configFile: false,
      logLevel: "silent",
      build: config,
      plugins: [tinynext(options), ...plugins],
    },
    null,
  );
  await builder.buildApp();
  const worker = path.join(dir, ".cloudflare/output/v1/workers/default");
  const out = options.workers
    ? path.join(worker, "assets")
    : path.join(dir, options.server ? "dist/client" : "dist");
  return {
    dir,
    bundle: () =>
      fs
        .globSync(path.join(worker, "bundle/**/*.js"))
        .map((file) => fs.readFileSync(file, "utf8"))
        .join("\n"),
    hasWorker: fs.existsSync(path.join(worker, "bundle")),
    has: (name: string) => fs.existsSync(path.join(out, name)),
    bytes: (name: string) => fs.readFileSync(path.join(out, name)),
    read: (name: string) => fs.readFileSync(path.join(out, name), "utf8"),
    config: () => fs.readFileSync(path.join(worker, "worker.config.json"), "utf8"),
    files: () => fs.readdirSync(out, { recursive: true }).map(String),
    scripts: () =>
      fs.existsSync(path.join(out, "assets"))
        ? fs.readdirSync(path.join(out, "assets")).filter((name) => name.endsWith(".js"))
        : [],
  };
}

export const page = (body: string, before = "") =>
  `${before}\nexport default function Page() { return ${body}; }`;
