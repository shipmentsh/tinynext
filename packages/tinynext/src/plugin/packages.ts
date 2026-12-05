import fs from "node:fs";

import { hasDirective } from "@vitejs/plugin-rsc/transforms";
import MagicString from "magic-string";
import { createIdResolver, parseSync } from "vite";
import type { Environment, Plugin } from "vite";

import { walkValues } from "./ast.js";
import type { Node } from "./ast.js";
import { runtime } from "./site.js";
import type { Site } from "./site.js";
import { hash } from "./sources.js";

const PACKAGE = /^(?!next\/|virtual:|node:)[\w@]/;
const COMPONENT = /^([A-Z]|default$)/;
const text = JSON.stringify;
const nameOf = (node: Node) => String(node.name ?? node.value);
const importedName = (node: Node) =>
  node.type === "ImportNamespaceSpecifier"
    ? "*"
    : node.type === "ImportDefaultSpecifier"
      ? "default"
      : nameOf(node.imported);

/** The members of a namespace that code uses, or null when it uses all of it. */
export function membersOf(program: unknown, name: string) {
  const members = new Set<string>();
  let whole = false;
  walkValues(program, (node, parent) => {
    if (node.type !== "Identifier" || node.name !== name || parent!.type.endsWith("Specifier"))
      return;
    const { type, object, property, key, computed, shorthand } = parent!;
    if (type === "MemberExpression" && object === node && !computed) members.add(property.name);
    else if (computed || shorthand || (property !== node && key !== node)) whole = true;
  });
  return whole ? null : members;
}

/** Where a name is from: a file, and what it's called there, or "*" for all of it. */
interface From {
  file: string;
  name: string;
}

interface Exports {
  code: string;
  client: boolean;
  /** Its names that can be client components. */
  names: string[];
  /** Other files' names. */
  named: Map<string, From>;
  /** Files it has every name of. */
  all: string[];
}

function readExports(file: string): Exports {
  const code = fs.readFileSync(file, "utf8");
  const body = parseSync(file, code).program.body as Node[];
  const client = hasDirective(body as never, "use client");
  const named = new Map<string, From>();
  const own: string[] = [];
  const all: string[] = [];
  const imported = new Map<string, From>();
  for (const node of body)
    if (node.type === "ImportDeclaration")
      for (const one of node.specifiers as Node[])
        imported.set(one.local.name, { file: node.source.value, name: importedName(one) });
  for (const node of body)
    if (node.type === "ExportAllDeclaration") {
      const from = node.source.value;
      if (node.exported) named.set(nameOf(node.exported), { file: from, name: "*" });
      else all.push(from);
    } else if (node.type === "ExportDefaultDeclaration") own.push("default");
    else if (node.type === "ExportNamedDeclaration") {
      const { id, declarations = [{ id }] } = (node.declaration ?? { declarations: [] }) as Node;
      for (const one of declarations as Node[]) if (one.id) own.push(one.id.name);
      for (const { local, exported } of node.specifiers as Node[]) {
        const name = nameOf(local);
        const from = node.source ? { file: node.source.value, name } : imported.get(name);
        if (from) named.set(nameOf(exported), from);
        else own.push(nameOf(exported));
      }
    }
  const names = [...named.keys(), ...(client ? own : [])].filter((name) => COMPONENT.test(name));
  return { code, client, names, named, all };
}

/** Makes client components of what server components import from a package's "use client" files. */
export function packages(site: Site): Plugin {
  let idResolver: ReturnType<typeof createIdResolver>;
  let client: Environment;
  const read = new Map<string, Exports>();

  function exportsOf(file: string) {
    if (!read.has(file)) read.set(file, readExports(file));
    return read.get(file)!;
  }

  async function resolve(environment: Environment, source: string, importer?: string) {
    const file = (await idResolver(environment, source, importer))?.split("?")[0];
    return file?.includes("/node_modules/") && /\.[cm]?jsx?$/.test(file) ? file : null;
  }

  /** The "use client" file a name is from, or a namespace's. `sure` when no other file can have it. */
  async function find(
    environment: Environment,
    file: string | null,
    [name, ...members]: string[],
    sure = true,
    seen = new Set<string>(),
  ): Promise<From | null> {
    if (!file) return null;
    if (!name) return { file, name: "*" };
    if (name === "*") return find(environment, file, members, false);
    const { client, code, names, named, all } = exportsOf(file);
    if (client) {
      // A CommonJS file's names are only in its text.
      const has = () =>
        all.length > 0 || names.includes(name) || (!names.length && code.includes(name));
      return !members.length && (sure || has()) ? { file, name } : null;
    }
    if (seen.has(file + name)) return null;
    seen.add(file + name);
    const from = named.get(name);
    if (from) {
      const isAll = from.name === "*";
      const next = isAll ? members : [from.name, ...members];
      return find(environment, await resolve(environment, from.file, file), next, !isAll, seen);
    }
    for (const source of name === "default" ? [] : all) {
      const next = await resolve(environment, source, file);
      const found = await find(environment, next, [name, ...members], false, seen);
      if (found) return found;
    }
    return null;
  }

  /** The names a file has that can be client components. */
  async function namesOf(
    environment: Environment,
    file: string | null,
    seen = new Set<string>(),
  ): Promise<string[]> {
    if (!file || seen.has(file)) return [];
    seen.add(file);
    const { names, all } = exportsOf(file);
    const more = new Set(names);
    for (const source of all)
      for (const name of await namesOf(environment, await resolve(environment, source, file), seen))
        if (name !== "default") more.add(name);
    return [...more];
  }

  /** A client component's id, as a package has it: a name, or a namespace and a name. */
  async function island(environment: Environment, source: string, names: string[], id: string) {
    const follow = async (environment: Environment) =>
      find(environment, await resolve(environment, source, id), names);
    const found = await follow(environment);
    if (!found || found.name === "*") return null;
    const made = {
      id: hash(`${site.rel(found.file)}#${found.name}`),
      file: site.rel(found.file),
      name: names.filter((name) => name !== "*").join("."),
      source,
      importer: id,
      from: (await follow(client)) ?? found,
    };
    site.islands.set(made.id, made);
    return made.id;
  }

  return {
    name: "tinynext:packages",
    sharedDuringBuild: true,
    applyToEnvironment: ({ name }) => site.isServer(name),
    configResolved(config) {
      idResolver = createIdResolver(config, {});
    },
    buildApp: {
      order: "pre",
      async handler({ environments }) {
        client = environments.client!;
      },
    },
    // Vite finds out when the browser asks for them, and has to reload the page.
    async configureServer({ environments }) {
      client = environments.client;
      const { include } = client.config.optimizeDeps;
      for (const [source, names] of site.sources().packages) {
        const file = PACKAGE.test(source) ? await resolve(client, source) : null;
        for (const name of names) {
          const found = await find(client, file, [name]);
          if (!found || (name === "*" && !exportsOf(found.file).client)) continue;
          include?.push(source);
          break;
        }
      }
    },
    transform: {
      filter: {
        id: { include: /\.([jt]sx?|mdx)$/, exclude: "**/node_modules/**" },
        code: /(\bfrom|\bimport\()\s*["'](?![./])/,
      },
      async handler(code, id) {
        if (site.isRuntime(id)) return;
        const program = this.parse(code);
        if (hasDirective(program.body as never, "use client")) return;

        const { environment } = this;
        const out = new MagicString(code);
        let count = 0;

        async function made(source: string, names: string[], shown: string, own: string) {
          const found = await island(environment, source, names, id);
          return found && `$$island(${text(found)}, ${text(shown)}, ${own})`;
        }

        /** Client components of a namespace, as an object's properties. */
        async function parts(
          source: string,
          name: string,
          shown: string,
          own: string,
          members?: Iterable<string>,
        ) {
          const path = name === "*" ? [] : [name];
          const at = await find(environment, await resolve(environment, source, id), path);
          if (at?.name !== "*") return [];
          const all: string[] = [];
          for (const member of members ?? (await namesOf(environment, at.file))) {
            if (!COMPONENT.test(member) || member === "default") continue;
            const found = await made(
              source,
              [name, member],
              `${shown}.${member}`,
              `${own}.${member}`,
            );
            if (found) all.push(`${member}: ${found}`);
          }
          return all;
        }

        /** What's imported, or a namespace, with its client components, when it has any. */
        async function value(
          source: string,
          name: string,
          shown: string,
          own: string,
          members: Set<string> | null = null,
        ) {
          const found = name !== "*" && (await made(source, [name], shown, own));
          if (found || name === "default") return found;
          const all = await parts(source, name, shown, own, members ?? undefined);
          if (!all.length) return null;
          const islands = new Set(all.map((one) => one.split(":")[0]));
          const rest = members
            ? [...members].filter((one) => !islands.has(one)).map((one) => `${one}: ${own}.${one}`)
            : [`...${own}`];
          return `{ ${[...rest, ...all].join(", ")} }`;
        }

        /** Exports a package's name, when it's a client component. */
        async function reexport(source: string, name: string, as: string) {
          const own = `$$own${count}`;
          const found = await value(source, name, as, own);
          if (!found) return "";
          const imported = name === "*" ? `* as ${own}` : `{ ${name} as ${own} }`;
          return `import ${imported} from ${text(source)};\nconst $$made${count} = ${found};\nexport { $$made${count++} as ${as} };\n`;
        }

        for (const node of program.body as Node[]) {
          const source = String(node.source?.value ?? "");
          if (!PACKAGE.test(source)) continue;
          if (node.type === "ImportDeclaration")
            for (const one of node.specifiers as Node[]) {
              const name = importedName(one);
              const local = String(one.local.name);
              const own = `$$${local}`;
              if (name !== "*" && !COMPONENT.test(name)) continue;
              const found = await value(source, name, local, own, membersOf(program, local));
              if (!found) continue;
              if (one.type === "ImportSpecifier")
                out.update(one.start, one.end, `${name} as ${own}`);
              else out.update(one.local.start, one.local.end, own);
              out.appendLeft(node.end, `\nconst ${local} = ${found};`);
            }
          else if (node.type === "ExportAllDeclaration") {
            if (node.exported) {
              const found = await reexport(source, "*", nameOf(node.exported));
              if (found) out.update(node.start, node.end, found);
            } else
              for (const name of await namesOf(environment, await resolve(environment, source, id)))
                if (name !== "default")
                  out.appendLeft(node.end, "\n" + (await reexport(source, name, name)));
          } else {
            const kept: string[] = [];
            let found = "";
            for (const { start, end, local, exported } of node.specifiers as Node[]) {
              const more = COMPONENT.test(nameOf(local))
                ? await reexport(source, nameOf(local), nameOf(exported))
                : "";
              if (more) found += more;
              else kept.push(code.slice(start, end));
            }
            if (found)
              out.update(
                node.start,
                node.end,
                `${found}export { ${kept.join(", ")} } from ${text(source)};`,
              );
          }
        }

        const loaded: Node[] = [];
        walkValues(program, (node) => {
          if (node.type === "ImportExpression" && PACKAGE.test(node.source.value ?? ""))
            loaded.push(node);
        });
        for (const { source, end } of loaded) {
          const all = await parts(String(source.value), "*", String(source.value), "all");
          if (all.length) out.appendLeft(end, `.then((all) => ({ ...all, ${all.join(", ")} }))`);
        }

        if (!out.hasChanged()) return;
        out.prepend(`import { island as $$island } from ${text(runtime("server/islands"))};\n`);
        return { code: out.toString(), map: out.generateMap({ hires: true }) };
      },
    },
  };
}
