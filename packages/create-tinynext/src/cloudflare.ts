import fs from "node:fs";
import path from "node:path";

type Entry = Record<string, unknown> & { binding: string };

/** JSON with comments and trailing commas, as Wrangler reads it. */
const parseJsonc = (text: string) =>
  JSON.parse(
    text
      .replaceAll(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (all, string) => string ?? "")
      .replaceAll(/,(\s*[}\]])/g, "$1"),
  ) as Record<string, unknown>;

const str = (value: unknown) => JSON.stringify(value);

/** Options as TypeScript, without those that aren't set. */
const options = (values: Record<string, unknown>) => {
  const set = Object.entries(values).filter(([, value]) => value !== undefined);
  return set.length ? `{ ${set.map(([key, value]) => `${key}: ${str(value)}`).join(", ")} }` : "";
};

/** Wrangler's binding lists, and the cf helper for each. */
const LISTS: Record<string, (entry: Entry) => string> = {
  kv_namespaces: ({ id }) => `kv(${options({ id })})`,
  r2_buckets: ({ bucket_name, jurisdiction }) =>
    `r2(${options({ name: bucket_name, jurisdiction })})`,
  d1_databases: ({ database_id, database_name }) =>
    `d1(${options({ id: database_id, name: database_name })})`,
  services: ({ service, entrypoint }) =>
    `worker(${options({ worker: service, exportName: entrypoint })})`,
  hyperdrive: ({ id }) => `hyperdrive(${options({ id })})`,
  vectorize: ({ index_name }) => `vectorize(${options({ name: index_name })})`,
  analytics_engine_datasets: ({ dataset }) =>
    `analyticsEngineDataset(${options({ name: dataset })})`,
};

const SINGLE: Record<string, string> = {
  ai: "ai()",
  browser: "browser()",
  images: "images()",
  version_metadata: "versionMetadata()",
};

/** What Wrangler has that cloudflare.config.ts gets from tinynext, or that only OpenNext used. */
const IGNORED = new Set([
  "$schema",
  "main",
  "name",
  "compatibility_date",
  "compatibility_flags",
  "assets",
  "observability",
  "vars",
  "queues",
  ...Object.keys(LISTS),
  ...Object.keys(SINGLE),
]);

/** OpenNext's own bindings: its caches, and the Worker calling itself. */
const isOpenNext = (binding: string, entry: Entry, name: unknown) =>
  /^(NEXT_|WORKER_SELF_REFERENCE$|ASSETS$)/.test(binding) || entry.service === name;

/** wrangler.jsonc as cloudflare.config.ts, with what it couldn't carry over. */
export const fromWrangler = (dir: string, fallbackName: string) => {
  const left: string[] = [];
  const file = ["wrangler.jsonc", "wrangler.json"].find((name) =>
    fs.existsSync(path.join(dir, name)),
  );
  if (!file) {
    if (fs.existsSync(path.join(dir, "wrangler.toml")))
      left.push(
        "wrangler.toml is kept: move its bindings to cloudflare.config.ts with `cf migrate`.",
      );
    return { config: undefined, file: undefined, left };
  }
  let wrangler: Record<string, unknown>;
  try {
    wrangler = parseJsonc(fs.readFileSync(path.join(dir, file), "utf8"));
  } catch {
    left.push(`${file} couldn't be read, so it's kept: move its bindings to cloudflare.config.ts.`);
    return { config: undefined, file: undefined, left };
  }

  const env: string[] = [];
  const add = (binding: string, helper: string) => env.push(`${binding}: bindings.${helper},`);
  for (const [key, make] of Object.entries(LISTS))
    for (const entry of (wrangler[key] as Entry[] | undefined) ?? [])
      if (!isOpenNext(entry.binding, entry, wrangler.name)) add(entry.binding, make(entry));
  for (const [key, helper] of Object.entries(SINGLE)) {
    const entry = wrangler[key] as Entry | undefined;
    if (entry?.binding && !(key === "images" && entry.binding === "IMAGES"))
      add(entry.binding, helper);
  }
  for (const entry of ((wrangler.queues as { producers?: Entry[] })?.producers ?? []) as Entry[])
    add(entry.binding, `queue(${options({ name: entry.queue })})`);
  if ((wrangler.queues as { consumers?: unknown[] })?.consumers?.length)
    left.push(`${file}: queue consumers aren't carried over.`);
  for (const [name, value] of Object.entries((wrangler.vars as Record<string, unknown>) ?? {}))
    add(
      name,
      typeof value === "string"
        ? `text(${str(value)})`
        : `json(${JSON.stringify(value, null, 1).replaceAll(/\n\s*/g, " ")})`,
    );
  for (const key of Object.keys(wrangler))
    if (!IGNORED.has(key)) left.push(`${file}'s ${key} isn't carried over.`);

  const flags = ((wrangler.compatibility_flags as string[]) ?? []).filter(
    (flag) => flag !== "global_fetch_strictly_public",
  );
  const config = `import ${env.length ? "{ bindings, defineConfig }" : "{ defineConfig }"} from "cf/config";

export default defineConfig({
  worker: {
    name: ${str(wrangler.name ?? fallbackName)},
    compatibilityDate: ${str(wrangler.compatibility_date ?? new Date().toISOString().slice(0, 10))},${
      flags.length ? `\n    compatibilityFlags: ${str(flags).replaceAll(",", ", ")},` : ""
    }
    observability: { enabled: true },${
      env.length ? `\n    env: {\n${env.map((line) => `      ${line}`).join("\n")}\n    },` : ""
    }
  },
});
`;
  return { config, file, left };
};

/** vinext's lines in cloudflare.config.ts: its entry, its caches and their exports, and its asset handling. */
export const withoutVinext = (text: string) => {
  // What @vinext/cloudflare's helpers made, such as `const cache = await createWorkersCacheConfig()`.
  const helpers = [...text.matchAll(/import \{([^}]*)\} from ["']@vinext\//g)].flatMap(
    ([, names]) =>
      names!.split(",").map((name) =>
        name
          .trim()
          .split(/\s+as\s+/)
          .pop()!,
      ),
  );
  const made = helpers.length
    ? [
        ...text.matchAll(new RegExp(`const (\\w+) = (?:await )?(?:${helpers.join("|")})\\(`, "g")),
      ].map(([, name]) => name!)
    : [];
  const spread = made.length ? new RegExp(`\\.\\.\\.(?:${made.join("|")})(?:\\.\\w+)?`) : /$^/;
  const lines = text.split("\n");
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index]!;
    if (/^\s*assets: \{\s*$/.test(line)) {
      // To the brace that closes it, past any of the objects in it.
      for (let depth = 0; index < lines.length; index++) {
        depth +=
          (lines[index]!.match(/\{/g) ?? []).length - (lines[index]!.match(/\}/g) ?? []).length;
        if (depth <= 0) break;
      }
      continue;
    }
    if (
      /from ["']@vinext\//.test(line) ||
      made.some((name) => line.includes(`const ${name} =`)) ||
      new RegExp(`^\\s*${spread.source},\\s*$`).test(line) ||
      /^\s*entrypoint: ["']vinext\//.test(line) ||
      /^\s*(ASSETS|VINEXT_\w+): bindings\./.test(line) ||
      /^\s*assets: \{.*\},\s*$/.test(line)
    )
      continue;
    // `exports: { ...existingExports, ...cache.exports }` keeps the site's own.
    line = line.replaceAll(new RegExp(`,?\\s*${spread.source}(?=\\s*[,}])`, "g"), "");
    if (/^\s*exports: \{\s*,?\s*\},?\s*$/.test(line)) continue;
    kept.push(line.replace(/\{\s*,\s*/, "{ "));
  }
  return kept.join("\n").replaceAll(/\n{3,}/g, "\n\n");
};

/** A Worker of the site's own, which wrapped vinext's handler, wraps tinynext's. */
export const rewriteEntry = (dir: string, config: string, left: string[]) => {
  const entry = /entrypoint: ["'](\.{1,2}\/[^"']+)["']/.exec(config)?.[1];
  if (!entry) return;
  const file = ["", ".ts", ".js", ".mts", ".mjs"]
    .map((ending) => path.join(dir, entry + ending))
    .find((name) => fs.existsSync(name) && fs.statSync(name).isFile());
  if (!file) return;
  const code = fs
    .readFileSync(file, "utf8")
    .replaceAll(/(["'])vinext\/server\/fetch-handler\1/g, '"tinynext/worker"');
  fs.writeFileSync(file, code);
  const name = path.relative(dir, file);
  if (/["'](vinext|@vinext\/[^"']+)(\/[^"']*)?["']/.test(code))
    left.push(`${name} still imports vinext: take it out.`);
  left.push(
    `${name} answers first only on the paths in cloudflare.config.ts's assets.runWorkerFirst. List its own paths there.`,
  );
};

/** Imports a vinext vite.config.ts can have, which tinynext's takes the place of. */
const VINEXT_IMPORTS =
  /^(vite|vite-plus|vinext|@cloudflare\/vite-plugin|@vinext\/.+|@vitejs\/plugin-(react|rsc)|@tailwindcss\/vite)$/;

/** Whether vinext's vite.config.ts only has what vinext's own setup writes. */
export const isPlainVinextConfig = (text: string) =>
  [...text.matchAll(/from\s+["']([^"']+)["']/g)].every(([, from]) => VINEXT_IMPORTS.test(from!));
