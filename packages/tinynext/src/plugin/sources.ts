import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const hash = (text: string | Uint8Array) =>
  crypto.createHash("sha256").update(text).digest("hex").slice(0, 8);

const DIRECTIVE =
  /^(?:\s|\/\/.*\n|\/\*(?:[^*]|\*(?!\/))*\*\/|(["'])use strict\1;?)*(["'])use (client|server)\2/;
const INLINE = /(?:^|[{;])\s*(["'])use server\1/m;
const IMPORTED =
  /\b(?:import\s+(?!type\b)|export\s+(?=[*{]))([^"';]+?)\s+from\s*["']([\w@][^"']*)/g;
const CODE = /\.([jt]sx?|mdx)$/;
// placeholder="blur" however it's written, and not CSS's blur or an element's blur().
const BLUR = /(["'`])blur\1|\bblurDataURL\b/;

/** What a file starts with. */
export const directiveOf = (code: string) => DIRECTIVE.exec(code)?.[3] as Directive | undefined;

type Directive = "client" | "server";

export interface Sources {
  /** Files that start with "use client", from the root. */
  client: string[];
  /** Files that start with "use server". */
  server: string[];
  /** Those that may have "use server" in a function. */
  inline: string[];
  /** What those without a directive import that isn't a path, with the names that can be components. */
  packages: [source: string, names: string[]][];
  /** Whether its code has blurred images. */
  blurs: boolean;
}

/** Looks through the project's own files for directives. */
export function scanSources(root: string, skip: string[]): Sources {
  const sources: Sources = { client: [], server: [], inline: [], packages: [], blurs: false };
  const packages = new Map<string, Set<string>>();
  const skipped = new Set(skip.map((dir) => path.resolve(root, dir)));
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!/^(\.|node_modules$)/.test(entry.name) && !skipped.has(file)) walk(file);
      } else if (CODE.test(entry.name) && !entry.name.endsWith(".d.ts")) {
        const code = fs.readFileSync(file, "utf8");
        // Text may have a directive in an example.
        const isText = file.endsWith(".mdx");
        const kind = isText ? undefined : directiveOf(code);
        const name = path.relative(root, file).split(path.sep).join("/");
        if (kind === "client") sources.client.push(name);
        else if (kind === "server") sources.server.push(name);
        else if (!isText && INLINE.test(code)) sources.inline.push(name);
        if (!kind)
          for (const [, clause, from] of code.matchAll(IMPORTED)) {
            const names = packages.get(from!) ?? new Set();
            packages.set(from!, names);
            for (const [one] of clause!.matchAll(/\*|\b[A-Z]\w*/g)) names.add(one);
            if (/^\w/.test(clause!)) names.add("default");
          }
        sources.blurs ||= BLUR.test(code);
      }
    }
  };
  walk(root);
  sources.packages = [...packages].map(([from, names]) => [from, [...names]]);
  return sources;
}
