import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import type { Logger, Rollup } from "vite";

/** Gzipped kilobytes a page may load with itself or right after, past which the build fails. */
export interface Budget {
  js?: number;
  css?: number;
}

export interface Loaded {
  /** The route's path, such as /blog/[slug]. */
  path: string;
  /** The page's script, as the build names it, if it has one. */
  script: string | null;
  /** Whether a module has a client component of the page without a start, which starts right away when it's on the screen. Null when none is. */
  eager: ((module: string) => boolean) | null;
  /** The page's style and stylesheet tags. */
  css: string;
}

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
const gzipped = (text: string) => gzipSync(text).length;

/** Prints what each page loads, gzipped: with the page, and later. Fails the build past the budget. */
export function report(
  pages: Loaded[],
  chunks: Rollup.OutputChunk[],
  outDir: string,
  logger: Logger,
  budget: Budget = {},
) {
  const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const size = new Map<string, number>();
  const sizeOf = (file: string) => {
    if (!size.has(file)) size.set(file, gzipped(byFile.get(file)?.code ?? ""));
    return size.get(file)!;
  };
  const filesOf = (script: string | null) => {
    const entry = chunks.find((chunk) => chunk.isEntry && chunk.name === `page-${script}`);
    const now = new Set<string>(entry ? [entry.fileName] : []);
    for (const file of now) byFile.get(file)?.imports.forEach((one) => now.add(one));
    const rest = chunks.find((chunk) => chunk.isEntry && chunk.name === `rest-${script}`);
    const later = new Set<string>(rest ? [rest.fileName] : []);
    for (const file of now) byFile.get(file)?.dynamicImports.forEach((one) => later.add(one));
    for (const file of later) {
      const chunk = byFile.get(file);
      for (const one of [...(chunk?.imports ?? []), ...(chunk?.dynamicImports ?? [])])
        if (!now.has(one)) later.add(one);
    }
    return { now, later };
  };
  /** What a page can load before it's idle: with itself, and for what could be on the screen. */
  const soonOf = (script: string | null, eager: Loaded["eager"]) => {
    const { now, later } = filesOf(script);
    const soon = new Set(now);
    if (eager)
      for (const file of later) {
        const { isEntry, name, facadeModuleId, moduleIds } = byFile.get(file)!;
        const rest = isEntry && name === `rest-${script}`;
        if (rest || [facadeModuleId ?? "", ...moduleIds].some(eager)) soon.add(file);
      }
    for (const file of soon) byFile.get(file)?.imports.forEach((one) => soon.add(one));
    return soon;
  };
  const css = new Map<string, number>();
  const cssOf = (tags: string) => {
    if (!css.has(tags))
      css.set(
        tags,
        [...tags.matchAll(/<style>([\s\S]*?)<\/style>|href="\/([^"]+\.css)"/g)].reduce(
          (sum, [, inline, file]) =>
            sum + gzipped(inline ?? fs.readFileSync(path.join(outDir, file!), "utf8")),
          0,
        ),
      );
    return css.get(tags)!;
  };

  const rows = new Map<string, { js: number; soon: number; later: number; css: number }>();
  for (const { path: at, script, eager, css } of pages) {
    const { now, later } = filesOf(script);
    const sum = (files: Set<string>) => [...files].reduce((total, file) => total + sizeOf(file), 0);
    const soon = sum(soonOf(script, eager));
    const row = { js: sum(now), soon, later: sum(later), css: cssOf(css) };
    const seen = rows.get(at) ?? row;
    // Pages of one route can show different client components, so each column keeps its largest.
    rows.set(at, {
      js: Math.max(seen.js, row.js),
      soon: Math.max(seen.soon, row.soon),
      later: Math.max(seen.later, row.later),
      css: Math.max(seen.css, row.css),
    });
  }
  if (!rows.size) return;

  const sorted = [...rows].sort(([a], [b]) => a.localeCompare(b));
  const wide = Math.max(...sorted.map(([at]) => at.length));
  logger.info("  Gzipped JavaScript and CSS of each page, with the page and later:");
  for (const [at, { js, later, css }] of sorted)
    logger.info(
      `  ${at.padEnd(wide)}  JS ${kb(js).padStart(8)}${later ? `, later ${kb(later)}` : ""}  CSS ${kb(css).padStart(8)}`,
    );

  const over = sorted.flatMap(([at, { js, soon, css }]) => [
    ...(budget.js !== undefined && soon > budget.js * 1024
      ? [
          `${at} has ${kb(soon)} of JS` +
            (soon > js ? ", with its client components that have no hydrate" : ""),
        ]
      : []),
    ...(budget.css !== undefined && css > budget.css * 1024 ? [`${at} has ${kb(css)} of CSS`] : []),
  ]);
  if (over.length)
    throw new Error(
      `Over the budget (${[
        budget.js !== undefined && `${budget.js} KB of JS`,
        budget.css !== undefined && `${budget.css} KB of CSS`,
      ]
        .filter(Boolean)
        .join(", ")}): ${over.join("; ")}.`,
    );
}
