import {
  hasDirective,
  transformDirectiveProxyExport,
  transformHoistInlineDirective,
  transformWrapExport,
} from "@vitejs/plugin-rsc/transforms";
import type { Plugin } from "vite";

import { walkValues } from "./ast.js";
import type { Node } from "./ast.js";
import { imageConfig } from "./images.js";
import { runtime } from "./site.js";
import type { Site } from "./site.js";
import { hash } from "./sources.js";

const JS = /\.[cm]?[jt]sx?(?:$|\?)/;
const blank = (code: string) =>
  code.replace(/(["'])use (client|server)\1;?/, (text) => " ".repeat(text.length));

const BROWSER = new RegExp(
  [
    /\buse[A-Z]|\b(on[A-Z]\w*|ref)["']?:|\bclass |\bimport\(|^export .* from/,
    // A form's function.
    /\b(action|formAction)["']?:\s*(?!["'`])/,
    /\b(window|self|globalThis|document|location|history|navigator|screen|localStorage|sessionStorage)\b/,
    /\b(matchMedia|customElements|addEventListener|dispatchEvent|fetch|crypto|performance|console)\b/,
    /\b(set(Timeout|Interval)|queueMicrotask|request(AnimationFrame|IdleCallback)|\w+Observer)\b/,
    /\b(createContext|Date|Math|Intl)\b/,
  ]
    .map(({ source }) => source)
    .join("|"),
  "m",
);
const PLAIN = /^(preact\/jsx-runtime|next\/(link|image)|.*\.(css|svg|png|jpe?g|gif|webp|avif))$/;

/** Whether a "use client" file has nothing for the browser to do. It's then left as HTML. */
const isPlain = (code: string, body: Node[]) =>
  !BROWSER.test(code) &&
  body.every((node) =>
    node.type === "ImportDeclaration"
      ? PLAIN.test(node.source.value)
      : node.type !== "ExpressionStatement" || node.directive,
  );

/** The directives in a file's functions. */
function directivesIn(program: unknown) {
  const found = new Set<string>();
  walkValues(program, ({ type, directive }) => {
    if (type === "ExpressionStatement" && directive) found.add(directive);
  });
  return found;
}

/** Compiles "use client" and "use server". Runs after Oxc and before Preact's own plugins. */
export function directives(site: Site): Plugin {
  return {
    name: "tinynext:directives",
    sharedDuringBuild: true,
    transform: {
      filter: {
        id: { include: JS, exclude: "**/node_modules/**" },
        code: /["']use (client|server|cache)/,
      },
      handler(code, id) {
        const ast = this.parse(code);
        const file = site.rel(id);
        // Next's example starts with "use client", and it's no component.
        if (file === imageConfig(site).loader) return;
        const server = site.isServer(this.environment.name);
        const body = ast.body as Parameters<typeof hasDirective>[0];
        const inside = directivesIn(ast);
        const rejectExportAll = (directive: string) => {
          if ((body as Node[]).some(({ type }) => type === "ExportAllDeclaration"))
            this.error(`${file}: a "${directive}" file can't have export *. Export each name.`);
        };

        if (hasDirective(body, "use client")) {
          if (inside.has("use server"))
            this.error(`${file}: a "use client" file can't have "use server". Import the action.`);
          if (!server || (!site.dev && isPlain(code, body as never))) return;
          rejectExportAll("use client");
          const { output } = transformWrapExport(blank(code), ast as never, {
            filter: (name) => /^[A-Z]/.test(name) || name === "default",
            runtime(value, name) {
              const island = { id: hash(`${file}#${name}`), file, name };
              site.islands.set(island.id, island);
              return `$$island("${island.id}", ${JSON.stringify(name === "default" ? nameOf(file) : name)}, ${value})`;
            },
          });
          output.prepend(
            `import { island as $$island } from ${JSON.stringify(runtime("server/islands"))};\n`,
          );
          return { code: output.toString(), map: output.generateMap({ hires: true }) };
        }

        const action = (name: string) => JSON.stringify(`${hash(file)}/${name}`);
        const needsServer = () => {
          if (!site.workers)
            this.error(`${file}: "use server" needs a server. Use tinynext({ workers: true }).`);
        };
        const registered = `import { registerAction as $$action } from ${JSON.stringify(runtime("server/actions"))};\n`;

        if (hasDirective(body, "use server")) {
          needsServer();
          rejectExportAll("use server");
          if (server) {
            site.actions.add(file);
            const { output } = transformWrapExport(blank(code), ast as never, {
              rejectNonAsyncFunction: true,
              runtime: (value, name) => `$$action(${action(name)}, ${value})`,
            });
            output.prepend(registered);
            return { code: output.toString(), map: output.generateMap({ hires: true }) };
          }
          const proxy = transformDirectiveProxyExport(ast as never, {
            code,
            directive: "use server",
            rejectNonAsyncFunction: true,
            runtime: (name) => `$$call(${action(name)})`,
          });
          if (!proxy) return;
          proxy.output.prepend(
            `import { call as $$call } from ${JSON.stringify(runtime("client/call"))};\n`,
          );
          return { code: proxy.output.toString(), map: null };
        }

        if (inside.has("use server")) {
          const { output, names } = transformHoistInlineDirective(code, ast as never, {
            directive: "use server",
            rejectNonAsyncFunction: true,
            runtime: (value, name, { bindVars }) => {
              if (bindVars.length)
                this.error(
                  `${file}: a server action uses ${bindVars.join(", ")} from the function around it, which the browser would have to send. Pass it with bind.`,
                );
              return `$$action(${action(name)}, ${value})`;
            },
          });
          if (names.length) {
            needsServer();
            if (!server) this.error(`${file} runs in the browser, so it can't have "use server".`);
            site.actions.add(file);
            // The endpoint has them before the component renders.
            output.prepend(registered);
            output.append(names.map((name) => `$$action(${action(name)}, ${name});`).join("\n"));
            return { code: output.toString(), map: output.generateMap({ hires: true }) };
          }
        }
        if ([...inside].some((one) => one.startsWith("use cache")))
          this.error(`${file}: "use cache" isn't supported.`);
      },
    },
  };
}

const nameOf = (file: string) =>
  file
    .split("/")
    .at(-1)!
    .replace(/\.\w+$/, "");
