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
import { membersOf } from "./packages.js";
import { runtime, STARTS } from "./site.js";
import type { Site, Start } from "./site.js";
import { hash } from "./sources.js";

const JS = /\.[cm]?[jt]sx?(?:$|\?)/;

/** The code without its "use client" or "use server", which the transforms add back their own way. */
function blank(code: string, body: Node[]) {
  const node = body.find(({ directive }) => /^use (client|server)$/.test(directive ?? ""));
  if (!node) return code;
  return code.slice(0, node.start) + " ".repeat(node.end - node.start) + code.slice(node.end);
}

/** Names that only mean something in the browser, or once it runs: hooks, globals and clocks. */
const BROWSER_NAMES = new RegExp(
  `^(${[
    /use(?!Id$)[A-Z]\w*/,
    /window|self|globalThis|document|location|history|navigator|screen|localStorage|sessionStorage/,
    /matchMedia|customElements|addEventListener|dispatchEvent|fetch|crypto|performance|console/,
    /set(Timeout|Interval)|queueMicrotask|request(AnimationFrame|IdleCallback)|\w+Observer/,
    /createContext|Date|Math|Intl/,
  ]
    .map(({ source }) => source)
    .join("|")})$`,
);
const HANDLER = /^(on[A-Z]\w*|ref)$/;
// A form's function, which isn't a URL.
const FORM_ACTION = /^(action|formAction)$/;

/** Whether code does something in the browser. Its strings and comments don't count. */
function usesBrowser(program: unknown) {
  let found = false;
  walkValues(program, (node) => {
    const { type, key, computed, value } = node;
    const name = type === "Property" && !computed ? String(key.name ?? key.value) : "";
    found ||=
      (type === "Identifier" && BROWSER_NAMES.test(node.name)) ||
      HANDLER.test(name) ||
      (FORM_ACTION.test(name) &&
        value.type !== "TemplateLiteral" &&
        typeof value.value !== "string") ||
      /^(Class(Declaration|Expression)|ImportExpression|ExportAllDeclaration)$/.test(type) ||
      (type === "ExportNamedDeclaration" && !!node.source);
  });
  return found;
}

const PLAIN = /^(preact\/jsx-runtime|next\/(link|image)|.*\.(css|svg|png|jpe?g|gif|webp|avif))$/;

const HOOKS = /^(react|preact\/(hooks|compat))$/;

/** Whether an import of React's hooks brings only useId, which gives the same ids on the server. */
const onlyUseId = (node: Node, program: unknown) =>
  HOOKS.test(node.source.value) &&
  (node.specifiers as Node[]).every(({ type, imported, local }) =>
    type === "ImportSpecifier"
      ? imported.name === "useId"
      : [...(membersOf(program, local.name) ?? ["*"])].every((member) => member === "useId"),
  );

/** Whether a "use client" file has nothing for the browser to do. It's then left as HTML. */
const isPlain = (program: { body: Node[] }) =>
  !usesBrowser(program) &&
  program.body.every((node) =>
    node.type === "ImportDeclaration"
      ? PLAIN.test(node.source.value) || onlyUseId(node, program)
      : node.type !== "ExpressionStatement" || node.directive,
  );

/** What a client file exports as `hydrate`, which only a string can be. */
function hydrateOf(body: Node[]): string | null | undefined {
  for (const node of body) {
    if (node.type !== "ExportNamedDeclaration" || node.declaration?.type !== "VariableDeclaration")
      continue;
    for (const { id, init } of node.declaration.declarations as Node[])
      if (id.name === "hydrate") return typeof init?.value === "string" ? init.value : null;
  }
}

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
        if ([...inside].some((one) => one.startsWith("use cache")))
          this.error(`${file}: "use cache" isn't supported.`);
        const rejectExportAll = (directive: string) => {
          if ((body as Node[]).some(({ type }) => type === "ExportAllDeclaration"))
            this.error(`${file}: a "${directive}" file can't have export *. Export each name.`);
        };

        if (hasDirective(body, "use client")) {
          if (inside.has("use server"))
            this.error(`${file}: a "use client" file can't have "use server". Import the action.`);
          if (!server || (!site.dev && isPlain(ast as never))) return;
          rejectExportAll("use client");
          const start = hydrateOf(body as never);
          if (start !== undefined && !STARTS.includes(start as Start))
            this.error(`${file}: hydrate is "use", "visible", "idle" or "load".`);
          // In dev all start with the page.
          const waits = start && start !== "load" && !site.dev;
          const { output } = transformWrapExport(blank(code, body as never), ast as never, {
            filter: (name) => /^[A-Z]/.test(name) || name === "default",
            runtime(value, name) {
              const island = {
                id: hash(`${file}#${name}`),
                file,
                name,
                ...(start && { start: start as Start }),
              };
              site.islands.set(island.id, island);
              return `$$island("${island.id}", ${JSON.stringify(name === "default" ? nameOf(file) : name)}, ${value}${waits ? ", true" : ""})`;
            },
          });
          output.prepend(
            `import { island as $$island } from ${JSON.stringify(runtime("server/islands"))};\n`,
          );
          return { code: output.toString(), map: output.generateMap({ hires: true }) };
        }

        const action = (name: string) => JSON.stringify(`${hash(file)}/${name}`);
        const needsServer = () => {
          if (!site.server)
            this.error(
              `${file}: "use server" needs a server. Use tinynext({ server: true }), or { workers: true } for Cloudflare Workers.`,
            );
        };
        const registered = `import { registerAction as $$action } from ${JSON.stringify(runtime("server/actions"))};\n`;

        if (hasDirective(body, "use server")) {
          needsServer();
          rejectExportAll("use server");
          if (server) {
            site.actions.add(file);
            const { output } = transformWrapExport(blank(code, body as never), ast as never, {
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
                  `${file}: a server action uses ${bindVars.join(", ")} from the function around it, which tinynext doesn't send. Pass it with bind: it's signed, so the browser can't change it, but it's in the page.`,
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
      },
    },
  };
}

const nameOf = (file: string) =>
  file
    .split("/")
    .at(-1)!
    .replace(/\.\w+$/, "");
