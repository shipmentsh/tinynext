import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const CONFIG_FILES = [
  "next.config.ts",
  "next.config.mjs",
  "next.config.js",
  "next.config.cjs",
];

type Rule = {
  source: string;
  destination?: string;
  permanent?: boolean;
  statusCode?: number;
  headers?: { key: string; value: string }[];
  has?: unknown;
  missing?: unknown;
  basePath?: false;
  locale?: false;
};

type Rewrites = Rule[] | { beforeFiles?: Rule[]; afterFiles?: Rule[]; fallback?: Rule[] };

type Read = {
  keys: string[];
  images?: Record<string, unknown>;
  env?: string[];
  basePath?: string;
  trailingSlash?: boolean;
  redirects?: Rule[];
  rewrites?: Rewrites;
  headers?: Rule[];
};

/** Runs the config in its own Node.js, as `next build` would, and keeps what can be written down. */
const LOAD = `
const { pathToFileURL } = await import("node:url");
const { writeSync } = await import("node:fs");
let config = (await import(pathToFileURL(process.argv[1]).href)).default ?? {};
if (typeof config === "function") config = await config("phase-production-build", { defaultConfig: {} });
const run = async (name) => (typeof config[name] === "function" ? await config[name]() : undefined);
writeSync(3, JSON.stringify({
  keys: Object.keys(config),
  images: config.images,
  env: config.env && Object.keys(config.env),
  basePath: config.basePath,
  trailingSlash: config.trailingSlash,
  redirects: await run("redirects"),
  rewrites: await run("rewrites"),
  headers: await run("headers"),
}));
`;

/** What tinynext needs nothing for. */
const DROPPED = new Set([
  "cacheComponents",
  "compress",
  "devIndicators",
  "eslint",
  "generateEtags",
  "output",
  "pageExtensions",
  "partialPrefetching",
  "poweredByHeader",
  "productionBrowserSourceMaps",
  "reactStrictMode",
  "transpilePackages",
  "turbopack",
  "typescript",
]);

const HANDLED = new Set(["images", "redirects", "rewrites", "headers"]);

const IMAGE_KEYS = new Set([
  "remotePatterns",
  "deviceSizes",
  "imageSizes",
  "qualities",
  "formats",
  "unoptimized",
  "loaderFile",
  "loader",
]);

/** A Next.js path as _redirects and _headers write it, where a last `:name*` is `*`. Null when it can't be. */
const toPattern = (source: string) => {
  if (source.endsWith("/(.*)")) return { at: `${source.slice(0, -5)}/*` };
  const splat = /\/:(\w+)[*+]$/.exec(source);
  const at = splat ? `${source.slice(0, splat.index)}/*` : source;
  if (/[()?+*]/.test(at.replace(/\/\*$/, ""))) return null;
  return { at, splat: splat?.[1] };
};

const conditions = (rule: Rule) =>
  rule.has !== undefined ||
  rule.missing !== undefined ||
  rule.basePath === false ||
  rule.locale === false;

/** A _redirects line, or why there can't be one. */
const toLine = (rule: Rule, status: number, kind: string) => {
  const pattern = toPattern(rule.source);
  if (!pattern || conditions(rule))
    return { left: `The ${kind} from ${rule.source} has more than _redirects can match.` };
  const to = pattern.splat
    ? rule.destination!.replaceAll(new RegExp(`:${pattern.splat}[*+]?`, "g"), ":splat")
    : rule.destination!;
  return { line: `${pattern.at} ${to} ${status}` };
};

const toImages = (images: Record<string, unknown>, left: string[]) => {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(images)) {
    if (IMAGE_KEYS.has(key)) kept[key] = value;
    else if (key === "domains")
      kept.remotePatterns = [
        ...((kept.remotePatterns as unknown[]) ?? []),
        ...(value as string[]).map((hostname) => ({ protocol: "https", hostname })),
      ];
    else left.push(`next.config's images.${key} isn't carried over.`);
  }
  // A URL comes out of JSON as text.
  if (Array.isArray(kept.remotePatterns))
    kept.remotePatterns = kept.remotePatterns.map((pattern) => {
      if (typeof pattern !== "string") return pattern;
      const { protocol, hostname, port, pathname, search } = new URL(pattern);
      return { protocol: protocol.slice(0, -1), hostname, port, pathname, search };
    });
  return kept;
};

/** next.config as tinynext's options, _redirects and _headers lines, and what's left to do by hand. */
export const readNextConfig = (dir: string) => {
  const file = CONFIG_FILES.find((name) => fs.existsSync(path.join(dir, name)));
  const left: string[] = [];
  const empty = { file, read: true, images: undefined, redirects: [], headers: [], left };
  if (!file) return empty;

  // OpenNext's dev setup starts Wrangler, so it's left out of a copy beside the config.
  const code = fs.readFileSync(path.join(dir, file), "utf8");
  const run = code.includes("initOpenNextCloudflareForDev") ? `.tinynext-${file}` : file;
  if (run !== file)
    fs.writeFileSync(
      path.join(dir, run),
      code.replaceAll(/^.*initOpenNextCloudflareForDev.*$/gm, ""),
    );
  const loaded = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", LOAD, path.join(dir, run)],
    // What the config logs goes to stdout, so the options come on a pipe of their own.
    {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe", "pipe"],
      timeout: 30000,
    },
  );
  if (run !== file) fs.rmSync(path.join(dir, run));
  let config: Read | undefined;
  try {
    if (loaded.status === 0) config = JSON.parse(loaded.output[3] as string) as Read;
  } catch {}
  if (!config) {
    const reason = loaded.stderr
      .trim()
      .split("\n")
      .find((line) => /Error/.test(line));
    left.push(
      `${file} couldn't be read${reason ? ` (${reason.trim()})` : ""}, so it's kept. Move its options to vite.config.ts and delete it.`,
    );
    return { ...empty, read: false };
  }

  for (const key of config.keys)
    if (
      !DROPPED.has(key) &&
      !HANDLED.has(key) &&
      !["env", "basePath", "trailingSlash"].includes(key)
    )
      left.push(`next.config's ${key} isn't carried over.`);
  if (config.env?.length)
    left.push(
      `next.config's env (${config.env.join(", ")}): put them in .env. Names starting with NEXT_PUBLIC_ reach the browser.`,
    );
  if (config.basePath)
    left.push(`basePath isn't supported: put the pages in a folder of app/ instead.`);
  if (config.trailingSlash)
    left.push("trailingSlash isn't supported: paths drop their last slash.");

  const redirects: string[] = [];
  const add = (result: { line?: string; left?: string }) =>
    result.line ? redirects.push(result.line) : left.push(result.left!);
  for (const rule of config.redirects ?? [])
    add(toLine(rule, rule.statusCode ?? (rule.permanent ? 308 : 307), "redirect"));
  const rewrites = Array.isArray(config.rewrites)
    ? config.rewrites
    : [
        ...(config.rewrites?.beforeFiles ?? []),
        ...(config.rewrites?.afterFiles ?? []),
        ...(config.rewrites?.fallback ?? []),
      ];
  for (const rule of rewrites)
    if (/^https?:/.test(rule.destination ?? ""))
      left.push(
        `The rewrite from ${rule.source} goes to another site, which needs a route.ts that fetches it.`,
      );
    else add(toLine(rule, 200, "rewrite"));

  const headers: string[] = [];
  for (const rule of config.headers ?? []) {
    const pattern = toPattern(rule.source);
    if (!pattern || conditions(rule)) {
      left.push(`The headers for ${rule.source} have more than _headers can match.`);
      continue;
    }
    headers.push(pattern.at, ...(rule.headers ?? []).map(({ key, value }) => `  ${key}: ${value}`));
  }

  return {
    file,
    read: true,
    images: config.images && toImages(config.images, left),
    redirects,
    headers,
    left,
  };
};
