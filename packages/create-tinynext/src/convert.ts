import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import tinynext from "../../tinynext/package.json" with { type: "json" };
import { fromWrangler, isPlainVinextConfig, rewriteEntry, withoutVinext } from "./cloudflare.ts";
import { commands } from "./make.ts";
import { managerFiles } from "./manager.ts";
import { CONFIG_FILES, readNextConfig } from "./next-config.ts";
import { IGNORED, starterDir } from "./starter.ts";

/** Where it runs: static files, Cloudflare Workers, or a Node.js server. */
export type Target = "static" | "workers" | "server";

type Package = {
  name?: string;
  type?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  engines?: Record<string, string>;
};

/** What Next.js needed, which tinynext has itself or doesn't need. */
const REPLACED = [
  "next",
  "react",
  "react-dom",
  "eslint-config-next",
  "@next/eslint-plugin-next",
  "@next/bundle-analyzer",
  "@next/font",
  "@next/mdx",
  "@mdx-js/loader",
  "@mdx-js/react",
  "@types/mdx",
  "typescript",
  "@tailwindcss/turbopack",
  "@tailwindcss/postcss",
  "@tailwindcss/webpack",
  "@opennextjs/cloudflare",
  "wrangler",
  "vinext",
  "@vinext/cloudflare",
  "react-server-dom-webpack",
  "@vitejs/plugin-react",
  "@vitejs/plugin-rsc",
];

const SKIPPED = new Set([
  "node_modules",
  ".next",
  ".git",
  "dist",
  "public",
  ".tinynext",
  ".cloudflare",
]);

const readJson = <T>(file: string) => JSON.parse(fs.readFileSync(file, "utf8")) as T;
const writeJson = (file: string, value: unknown) =>
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

/** A Next.js site as is, on OpenNext's Cloudflare adapter, or on vinext. */
export type Kind = "next" | "opennext" | "vinext";

/** What kind of Next.js site `dir` has, if it has one. */
export const kindOf = (dir: string): Kind | undefined => {
  const file = path.join(dir, "package.json");
  if (!fs.existsSync(file)) return;
  const { dependencies, devDependencies } = readJson<Package>(file);
  const all = { ...dependencies, ...devDependencies };
  if ("vinext" in all) return "vinext";
  if ("@opennextjs/cloudflare" in all) return "opennext";
  if ("next" in all) return "next";
};

/** Where a site runs already, when that's known: OpenNext and vinext's Cloudflare setup are Workers. */
export const targetOf = (dir: string, kind: Kind): Target | undefined => {
  if (kind === "opennext") return "workers";
  if (kind === "vinext" && fs.existsSync(path.join(dir, "cloudflare.config.ts"))) return "workers";
};

/** Whether git has changes in `dir` that aren't committed. */
export const hasChanges = (dir: string) => {
  const status = spawnSync("git", ["status", "--porcelain", "--", "."], {
    cwd: dir,
    encoding: "utf8",
  });
  return status.status === 0 && status.stdout.trim() !== "";
};

/** The site's source files, without what installs and builds make. */
function* sources(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIPPED.has(entry.name)) continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(file);
    else if (/\.[cm]?[jt]sx?$/.test(entry.name)) yield file;
  }
}

/** Why the site needs a server, if it does. */
export const serverReason = (dir: string) => {
  const middleware = middlewareFile(dir);
  if (middleware) return `${middleware} runs before its pages`;
  for (const file of sources(dir)) {
    const code = fs.readFileSync(file, "utf8");
    const name = path.relative(dir, file);
    if (/^\s*["']use server["']/m.test(code)) return `${name} has server actions`;
    if (/from\s+["']next\/headers["']/.test(code)) return `${name} reads cookies or headers`;
    if (/dynamic\s*=\s*["']force-dynamic["']/.test(code)) return `${name} renders on each request`;
    if (/export\s+const\s+revalidate\s*=\s*[1-9]/.test(code)) return `${name} revalidates`;
    if (
      /(^|[/\\])route\.[jt]sx?$/.test(name) &&
      /export\s+(async\s+)?(function|const)\s+(POST|PUT|PATCH|DELETE)\b/.test(code)
    )
      return `${name} takes requests`;
  }
};

/** Options as TypeScript: on one line when they fit, with names unquoted where they can be. */
const toCode = (value: unknown, at = ""): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const inner = `${at}  `;
  const list = Array.isArray(value);
  const items = list
    ? value.map((item) => toCode(item, inner))
    : Object.entries(value).map(
        ([key, item]) =>
          `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)}: ${toCode(item, inner)}`,
      );
  if (!items.length) return list ? "[]" : "{}";
  const line = list ? `[${items.join(", ")}]` : `{ ${items.join(", ")} }`;
  if (at.length + line.length <= 80 && !line.includes("\n")) return line;
  return `${list ? "[" : "{"}\n${items.map((item) => `${inner}${item},`).join("\n")}\n${at}${list ? "]" : "}"}`;
};

const viteConfig = (options: Record<string, unknown>, tailwind: boolean) => `${
  tailwind ? 'import tailwindcss from "@tailwindcss/vite";\n' : ""
}import tinynext from "tinynext";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [tinynext(${Object.keys(options).length ? toCode(options, "  ") : ""})${
    tailwind ? ", tailwindcss()" : ""
  }],
});
`;

/** A PostCSS config that only had Tailwind's plugin, which Vite's takes the place of. */
const removePostcss = (dir: string) => {
  for (const name of ["postcss.config.mjs", "postcss.config.js", "postcss.config.cjs"]) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) continue;
    const plugins = fs.readFileSync(file, "utf8").match(/["']?[@\w/-]+["']?\s*:/g) ?? [];
    if (plugins.every((plugin) => /plugins|tailwindcss/.test(plugin))) fs.rmSync(file);
  }
};

/** AGENTS.md without Next.js's blocks, which \`next dev\` wrote, and with the starter's notes. */
const setAgents = (dir: string, target: Target) => {
  const file = path.join(dir, "AGENTS.md");
  const own = fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .replaceAll(/<!-- BEGIN:nextjs-[\w-]+ -->[\s\S]*?<!-- END:nextjs-[\w-]+ -->\n*/g, "")
        .trim()
    : "";
  const notes = commands(
    fs.readFileSync(
      path.join(starterDir(target === "workers" ? "workers" : "static"), "AGENTS.md"),
      "utf8",
    ),
  );
  fs.writeFileSync(
    file,
    own ? `${own}\n\n${notes.replace(/^# .*\n\n/, "## tinynext\n\n")}` : notes,
  );
};

const scriptFor = (target: Target, command: string) =>
  ({
    dev: "vp dev",
    build: "vp build",
    start: target === "server" ? "tinynext start" : "vp preview",
    lint: "vp lint",
  })[command];

const setPackage = (dir: string, target: Target) => {
  const file = path.join(dir, "package.json");
  const site = readJson<Package>(file);
  const starter = readJson<Package>(
    path.join(starterDir(target === "workers" ? "workers" : "static"), "package.json"),
  );
  const all = { ...site.dependencies, ...site.devDependencies };
  const tailwind = all.tailwindcss;
  // Tailwind 4 has a Vite plugin. 3 keeps its PostCSS config, which Vite reads.
  const tailwind4 = Boolean(
    tailwind &&
    (/^\D*4(\.|$)/.test(tailwind) ||
      "@tailwindcss/postcss" in all ||
      "@tailwindcss/turbopack" in all),
  );
  for (const name of REPLACED) {
    delete site.dependencies?.[name];
    delete site.devDependencies?.[name];
  }
  site.dependencies = {
    ...site.dependencies,
    ...starter.dependencies,
    tinynext: `^${tinynext.version}`,
  };
  site.devDependencies = { ...site.devDependencies, ...starter.devDependencies };
  if (tailwind4) site.devDependencies["@tailwindcss/vite"] = tailwind!;
  const scripts = (site.scripts ??= {});
  for (const [name, command] of Object.entries(scripts)) {
    // OpenNext's and vinext's own, and Wrangler's types.
    if (
      name.endsWith(":vinext") ||
      /opennextjs-cloudflare|vinext-cloudflare|^wrangler /.test(command)
    ) {
      delete scripts[name];
      continue;
    }
    // Vite+ has vp, not vite.
    const run = /^(next|vinext|vite)(?: (dev|build|start|lint|preview))?(?:\s|$)/.exec(command);
    if (run) scripts[name] = scriptFor(target, run[2] === "preview" ? "start" : (run[2] ?? "dev"))!;
  }
  scripts.preview ??= "vp preview";
  scripts.format ??= "vp check --fix";
  scripts.check ??= "vp check";
  if (target === "workers") scripts.deploy ??= "cf deploy";
  if (target === "server") scripts.start ??= "tinynext start";
  site.engines ??= starter.engines;
  writeJson(file, site);
  return { name: site.name, tailwind: tailwind4 };
};

/** Next.js's tsconfig, with tinynext's types instead of its plugin and generated files. */
const setTsconfig = (dir: string, left: string[]) => {
  const file = path.join(dir, "tsconfig.json");
  if (!fs.existsSync(file)) return;
  const site = readJson<Package>(path.join(dir, "package.json"));
  let config: { compilerOptions?: Record<string, unknown>; include?: string[] };
  try {
    config = readJson(file);
  } catch {
    left.push(
      `tsconfig.json has comments, so it's kept: add "types": ["tinynext/types"] and drop the next plugin.`,
    );
    return;
  }
  const options = (config.compilerOptions ??= {});
  const plugins = ((options.plugins as { name: string }[]) ?? []).filter(
    ({ name }) => name !== "next",
  );
  if (plugins.length) options.plugins = plugins;
  else delete options.plugins;
  if (options.jsx === "preserve") options.jsx = "react-jsx";
  // Without "types", TypeScript had every @types package. With it, only those named.
  const types =
    (options.types as string[]) ??
    Object.keys({ ...site.dependencies, ...site.devDependencies })
      .filter((name) => name.startsWith("@types/"))
      .map((name) => name.slice("@types/".length));
  if (!types.includes("tinynext/types")) options.types = [...types, "tinynext/types"];
  if (config.include)
    config.include = config.include.filter((name) => !/^(next-env\.d\.ts|\.next\/)/.test(name));
  writeJson(file, config);
};

/** Vite+ and tinynext's own files are modules, unless a CommonJS file is left at the root. */
const setModuleType = (dir: string) => {
  const file = path.join(dir, "package.json");
  const site = readJson<Package>(file);
  const commonJs = fs
    .readdirSync(dir)
    .some(
      (name) =>
        name.endsWith(".js") &&
        /module\.exports|require\(/.test(fs.readFileSync(path.join(dir, name), "utf8")),
    );
  if (site.type || commonJs) return;
  site.type = "module";
  writeJson(file, site);
};

/** Settings files the package manager needs, and what to add to those the site has already. */
const setManagerFiles = (dir: string, target: Target, left: string[]) => {
  for (const [name, text] of Object.entries(managerFiles(target === "workers"))) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) fs.writeFileSync(file, text);
    else if (!fs.readFileSync(file, "utf8").includes(text.split(":")[0]!))
      left.push(`Add this to ${name}:\n${text.trim()}`);
  }
};

const appendLines = (file: string, lines: string[]) => {
  if (!lines.length) return;
  const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const gap = before && !before.endsWith("\n") ? "\n" : "";
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${before}${gap}${lines.join("\n")}\n`);
};

const setGitignore = (dir: string) => {
  const file = path.join(dir, ".gitignore");
  const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n") : [];
  appendLines(
    file,
    IGNORED.filter((name) => !lines.some((line) => line.replace(/^\//, "") === name)),
  );
};

const middlewareFile = (dir: string) =>
  ["middleware", "proxy"]
    .flatMap((name) =>
      ["", "src/"].flatMap((at) => ["ts", "js"].map((type) => `${at}${name}.${type}`)),
    )
    .find((file) => fs.existsSync(path.join(dir, file)));

/** What tinynext doesn't do, which the site has. */
const unsupported = (dir: string) => {
  const left: string[] = [];
  if (has(dir, "pages", "src/pages"))
    left.push("pages/ is the Pages Router, which tinynext doesn't have. Move its pages to app/.");
  return left;
};

/** create-next-app's ESLint config, which only has Next.js's rules: `vp check` lints instead. */
const ESLINT_FILES = ["eslint.config.mjs", "eslint.config.js", ".eslintrc.json"];
const NEXT_ONLY =
  /^(eslint\/config|eslint-config-next(\/.*)?|@eslint\/eslintrc|(node:)?(url|path))$/;

const replaceEslint = (dir: string, left: string[]) => {
  for (const name of ESLINT_FILES) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) continue;
    const code = fs.readFileSync(file, "utf8");
    if (!code.includes("eslint-config-next") && !code.includes("next/core-web-vitals")) continue;
    const sources = [...code.matchAll(/(?:from|require\()\s*["']([^"']+)["']/g)].map(
      ([, from]) => from!,
    );
    if (!sources.every((from) => NEXT_ONLY.test(from))) {
      left.push(
        `${name} uses eslint-config-next, which is removed. Take it out of the config, or delete the file and use \`vp check\`.`,
      );
      continue;
    }
    fs.rmSync(file);
    const pkgFile = path.join(dir, "package.json");
    const site = readJson<Package>(pkgFile);
    for (const deps of [site.dependencies, site.devDependencies])
      for (const dep of ["eslint", "@eslint/eslintrc"]) delete deps?.[dep];
    if (site.scripts?.lint && /^(eslint|next lint)\b/.test(site.scripts.lint))
      site.scripts.lint = "vp lint";
    writeJson(pkgFile, site);
  }
};

/** OpenNext's config and dev variables, and its getCloudflareContext() as `env` from Workers. */
const removeOpenNext = (dir: string, left: string[]) => {
  fs.rmSync(path.join(dir, "open-next.config.ts"), { force: true });
  const vars = path.join(dir, ".dev.vars");
  if (fs.existsSync(vars) && /^(NEXTJS_ENV=\w+\s*)?$/.test(fs.readFileSync(vars, "utf8")))
    fs.rmSync(vars);
  for (const file of sources(dir)) {
    const code = fs.readFileSync(file, "utf8");
    if (!code.includes("@opennextjs/cloudflare")) continue;
    const changed = code
      .replaceAll(/^\s*const \{ env \} = (await )?getCloudflareContext\([^)]*\);\n/gm, "")
      .replaceAll(/\(await getCloudflareContext\([^)]*\)\)\.env\b/g, "env")
      .replaceAll(/getCloudflareContext\([^)]*\)\.env\b/g, "env");
    const used = changed.replace(/^import .*\n|^\s*\/\/.*$|\/\*[\s\S]*?\*\//gm, "");
    if (used.includes("getCloudflareContext")) {
      left.push(
        `${path.relative(dir, file)} uses getCloudflareContext() for more than env. Use \`env\`, \`waitUntil\` and \`exports\` from "cloudflare:workers".`,
      );
      continue;
    }
    fs.writeFileSync(
      file,
      changed.replace(
        /^import \{ getCloudflareContext \} from ["']@opennextjs\/cloudflare["'];?$/m,
        'import { env } from "cloudflare:workers";',
      ),
    );
  }
};

const VITE_CONFIGS = ["ts", "mts", "js", "mjs", "cjs"].map((ending) => `vite.config.${ending}`);
const has = (dir: string, ...files: string[]) =>
  files.some((file) => fs.existsSync(path.join(dir, file)));

/** Why the site in `dir` can't be converted, if it can't. */
export const cantConvert = (dir: string, kind: Kind) => {
  const vite = VITE_CONFIGS.find((file) => has(dir, file));
  if (vite && kind !== "vinext")
    return `It already has a ${vite}. Add tinynext() to its plugins instead.`;
  if (vite && !isPlainVinextConfig(fs.readFileSync(path.join(dir, vite), "utf8")))
    return `${vite} has plugins besides vinext's. Swap vinext() and cloudflare() in it for tinynext({ workers: true }) by hand.`;
  if (has(dir, "pages", "src/pages") && !has(dir, "app", "src/app"))
    return "tinynext has the App Router only. Move pages/ to app/ first.";
};

/** Turns the Next.js site in `dir` into a tinynext one, and says what's left to do by hand. */
export const convert = (dir: string, target: Target, kind: Kind = "next") => {
  const config = readNextConfig(dir);
  const left = [...config.left];
  const wrangler = kind === "opennext" ? fromWrangler(dir, path.basename(dir)) : undefined;
  left.push(...(wrangler?.left ?? []));
  for (const file of VITE_CONFIGS) fs.rmSync(path.join(dir, file), { force: true });

  const { name, tailwind } = setPackage(dir, target);
  const options = {
    ...(target === "workers" && { workers: true }),
    ...(target === "server" && { server: true }),
    ...(config.images && Object.keys(config.images).length && { images: config.images }),
  };
  fs.writeFileSync(path.join(dir, "vite.config.ts"), viteConfig(options, tailwind));
  if (tailwind) removePostcss(dir);
  setAgents(dir, target);
  const cloudflareConfig = path.join(dir, "cloudflare.config.ts");
  if (wrangler?.config) {
    fs.writeFileSync(cloudflareConfig, wrangler.config);
    fs.rmSync(path.join(dir, wrangler.file!));
  }
  if (kind === "vinext" && fs.existsSync(cloudflareConfig)) {
    const own = withoutVinext(fs.readFileSync(cloudflareConfig, "utf8"));
    fs.writeFileSync(cloudflareConfig, own);
    rewriteEntry(dir, own, left);
    if (own.includes("vinext"))
      left.push("cloudflare.config.ts still has vinext in it: take it out.");
  }
  if (kind === "opennext") removeOpenNext(dir, left);
  if (target === "workers" && !fs.existsSync(cloudflareConfig))
    fs.writeFileSync(
      path.join(dir, "cloudflare.config.ts"),
      fs
        .readFileSync(path.join(starterDir("workers"), "cloudflare.config.ts"), "utf8")
        .replace('"site"', JSON.stringify((name ?? path.basename(dir)).replace(/^@[^/]+\//, ""))),
    );
  setTsconfig(dir, left);
  replaceEslint(dir, left);
  setGitignore(dir);
  appendLines(path.join(dir, "public/_redirects"), config.redirects);
  appendLines(path.join(dir, "public/_headers"), config.headers);

  fs.rmSync(path.join(dir, "next-env.d.ts"), { force: true });
  if (config.read)
    for (const file of CONFIG_FILES) fs.rmSync(path.join(dir, file), { force: true });

  setModuleType(dir);
  setManagerFiles(dir, target, left);
  return [...left, ...unsupported(dir)];
};
