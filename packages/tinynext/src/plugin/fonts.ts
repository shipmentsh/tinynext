import fs from "node:fs";
import path from "node:path";

import MagicString from "magic-string";
import { normalizePath } from "vite";
import type { Plugin } from "vite";

import { walkValues } from "./ast.js";
import type { Node } from "./ast.js";
import { escape } from "./routes.js";
import type { Site } from "./site.js";
import { hash } from "./sources.js";

interface Options {
  weight?: string | string[];
  style?: string | string[];
  display?: string;
  variable?: string;
  preload?: boolean;
  /** Not one of Next.js's. */
  load?: "idle";
  split?: boolean;
  fallback?: string[];
  adjustFontFallback?: boolean | string;
  /** Of Google's. */
  subsets?: string[];
  axes?: string[];
  /** Of a file. */
  src?: string | Source[];
  declarations?: { prop: string; value: string }[];
}

interface Source {
  path: string;
  weight?: string;
  style?: string;
}

/** A font as its call is compiled. */
interface Font {
  family: string;
  /** Its @font-face rules. */
  faces: string[];
  /** The files a page that uses it fetches first. */
  preload: string[];
  /** The file its fallback is measured by. */
  measured?: string;
  /** What's measured against it. */
  similar: keyof typeof SIMILAR;
  weights: string[];
  styles: string[];
}

/** Fonts every computer has, measured as @capsizecss/unpack does. */
const SIMILAR = {
  Arial: { unitsPerEm: 2048, xWidthAvg: 913 },
  "Times New Roman": { unitsPerEm: 2048, xWidthAvg: 832 },
};
const FORMATS: Record<string, string> = {
  ttf: "truetype",
  otf: "opentype",
  eot: "embedded-opentype",
};
// Google sends woff2 to browsers that have it.
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const FACE = /(?:\/\* (.+?) \*\/\s*)?(@font-face\s*\{[^}]*\})/g;
const FONT_URL = /url\((https:[^)]+)\)/;

/** What most text is written in: what's on a keyboard, and the quotes, dashes, currencies and signs around it. */
const EVERYDAY =
  Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("") +
  "\u00a0‘’“”–—…•·€£¥©®™°×−←→";
/** What else Google's file for Latin has, such as accents. Other subsets have files of their own. */
const LATIN = /[\u00a1-\u00ffŒœ]/g;

/** What a font with `split` has in its first file: everyday characters, and those in the site's own files. */
function charactersOf(root: string) {
  const own = fs
    .globSync("**/*.{tsx,ts,jsx,js,mdx,md,json}", {
      cwd: root,
      exclude: (name) => /^(node_modules|dist|\..+)$/.test(path.basename(name)),
    })
    .flatMap((file) => fs.readFileSync(path.join(root, file), "utf8").match(LATIN) ?? []);
  return EVERYDAY + [...new Set(own)].sort().join("");
}

const text = JSON.stringify;
const list = (value: string | string[] | undefined) =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

/** Makes a font's CSS and files of every call to next/font, which is then only its class names. */
export function fonts(site: Site): Plugin {
  let dir = "";
  let characters: string | undefined;
  /** Google's, which are the same every time. */
  const made = new Map<string, ReturnType<typeof make>>();

  async function make(
    name: string | null,
    source: string | null,
    options: Options,
    from: string,
    warn: (text: string) => void,
  ) {
    if (!name && options.split) throw new Error("only Google's fonts can have split.");
    // In dev it's one file.
    const first = options.split && !site.dev ? (characters ??= charactersOf(site.root)) : null;
    const font = name
      ? await google(name, options, dir, site.dev ? warn : null, first)
      : local(source!, options, dir, path.dirname(from));
    const { family } = font;
    // The build has those that wait in a stylesheet of their own.
    const waits = options.load === "idle" && !site.dev;
    const faces = waits ? [] : [...font.faces];
    const families = [`'${family}'`];
    if (font.measured && options.adjustFontFallback !== false) {
      faces.push(await fallbackFace(`${family} Fallback`, font.measured, font.similar));
      families.push(`'${family} Fallback'`);
    }
    const fontFamily = [...families, ...(options.fallback ?? [])].join(", ");
    const [weight, ...weights] = font.weights;
    const [style, ...styles] = font.styles;
    const single = {
      ...(weight && !weights.length && /^\d+$/.test(weight) && { fontWeight: Number(weight) }),
      ...(style && !styles.length && { fontStyle: style }),
    };
    const css = (key: string) =>
      [
        ...faces,
        `.__className_${key}{font-family:${fontFamily}${single.fontWeight ? `;font-weight:${single.fontWeight}` : ""}${single.fontStyle ? `;font-style:${single.fontStyle}` : ""}}`,
        ...(options.variable ? [`.__variable_${key}{${options.variable}:${fontFamily}}`] : []),
      ].join("\n");
    const key = hash(css(""));
    const file = normalizePath(path.join(dir, `${key}.css`));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, css(key));
    if (waits) site.idleFonts.set(site.rel(file), { css: font.faces.join("\n"), dir });
    else if (options.preload !== false)
      site.fonts.set(
        site.rel(file),
        font.preload.map((one) => site.rel(one)),
      );
    const value = {
      className: `__className_${key}`,
      ...(options.variable && { variable: `__variable_${key}` }),
      style: { fontFamily, ...single },
    };
    return { file, value, watch: name ? [] : font.preload };
  }

  return {
    name: "tinynext:fonts",
    sharedDuringBuild: true,
    configResolved({ cacheDir }) {
      dir = path.join(cacheDir, "tinynext/fonts");
    },
    transform: {
      filter: { id: /\.[cm]?[jt]sx?(?:$|\?)/, code: /["']next\/font\/(google|local)["']/ },
      async handler(code, id) {
        const { body } = this.parse(code) as unknown as { body: Node[] };
        const out = new MagicString(code);
        /** What was imported, by its name here. Null is a local font. */
        const imported = new Map<string, string | null>();
        let end = 0;
        for (const node of body) {
          if (node.type !== "ImportDeclaration") continue;
          const from = /^next\/font\/(google|local)$/.exec(node.source.value)?.[1];
          if (!from) continue;
          for (const one of node.specifiers) {
            if (one.type === "ImportNamespaceSpecifier")
              this.error(`${site.rel(id)}: fonts are imported by their names, not with "*".`);
            imported.set(
              one.local.name,
              from === "google" ? String(one.imported?.name).replaceAll("_", " ") : null,
            );
          }
          out.remove(node.start, node.end);
          end ||= node.end;
        }
        if (!imported.size) return;
        const file = site.rel(id);
        const done = new Set<Node>();
        const css = new Set<string>();
        for (const node of body) {
          const declared: Node = node.declaration ?? node;
          if (declared.type !== "VariableDeclaration") continue;
          for (const { id: variable, init: call } of declared.declarations as Node[]) {
            const name = call?.type === "CallExpression" && imported.get(call.callee.name);
            if (name === false || name === undefined) continue;
            done.add(call);
            const fail = (why: string) => this.error(`${file}: ${name ?? "localFont"}: ${why}`);
            let options: Options = {};
            try {
              if (call.arguments.length) options = literal(call.arguments[0]) as Options;
            } catch {
              fail("the options of a font have to be written out where it's called.");
            }
            const source = name === null ? String(variable.name) : null;
            const key = text([name, options]);
            let font = name === null ? undefined : made.get(key);
            if (!font) {
              font = make(name, source, options, id.split("?")[0]!, (why) => this.warn(why));
              // A local font's files are where this file is, so another file can't share it.
              if (name !== null) made.set(key, font);
            }
            const {
              value,
              file: styles,
              watch,
            } = await font.catch((error: unknown) => {
              made.delete(key);
              return fail((error as Error).message);
            });
            css.add(styles);
            for (const one of watch) this.addWatchFile(one);
            out.update(call.start, call.end, text(value));
          }
        }
        walkValues({ type: "Program", body }, (node) => {
          if (node.type === "CallExpression" && imported.has(node.callee.name) && !done.has(node))
            this.error(`${file}: a font is called at the top of a file, and kept in a const.`);
        });
        // After a directive.
        out.appendLeft(end, [...css].map((one) => `import ${text(one)};`).join(""));
        return { code: out.toString(), map: out.generateMap({ hires: true }) };
      },
    },
  };
}

/** A file as CSS in this folder has it. */
const urlFrom = (dir: string, file: string) =>
  `url(${text(normalizePath(path.relative(dir, file)).replace(/^(?!\.)/, "./"))})`;

/** The value of an expression that's written out. */
function literal(node: Node): unknown {
  switch (node.type) {
    case "Literal":
      return node.value;
    case "TemplateLiteral":
      if (node.expressions.length) break;
      return node.quasis[0].value.cooked;
    case "UnaryExpression":
      if (node.operator === "!") return !literal(node.argument);
      if (node.operator === "void") return undefined;
      break;
    case "Identifier":
      if (node.name === "undefined") return undefined;
      break;
    case "ArrayExpression":
      return node.elements.map(literal);
    case "ObjectExpression":
      return Object.fromEntries(
        node.properties.map((one: Node) => {
          if (one.type !== "Property" || one.computed || one.shorthand) throw new Error();
          return [one.key.name ?? one.key.value, literal(one.value)];
        }),
      );
  }
  throw new Error();
}

let googleFontsCsv: string | undefined;

/** What Google has of a family. */
function familyOf(name: string) {
  googleFontsCsv ??= fs.readFileSync(
    new URL("../../types/google-fonts.csv", import.meta.url),
    "utf8",
  );
  const line = googleFontsCsv.match(new RegExp(`^${escape(name)},.*$`, "m"))?.[0];
  if (!line) throw new Error("Google has no font with this name.");
  const [, normal = "", italic = "", axes = "", kind] = line.split(",");
  const weights = (digits: string) => digits.split("").map((digit) => `${digit}00`);
  return {
    weights: { normal: weights(normal), italic: weights(italic) },
    axes: new Map(axes.split(";").map((axis) => axis.split(" ") as [string, string])),
    isVariable: !!axes,
    isSerif: kind === "serif",
  };
}

/** Small letters come before capitals in what Google is asked for. */
const byTag = (a: string, b: string) =>
  Number(a < "a") - Number(b < "a") || (a < b ? -1 : Number(a > b));

/** The stylesheet Google has for these options. */
function googleUrl(name: string, options: Options) {
  const family = familyOf(name);
  const styles = list(options.style);
  if (!styles.length) styles.push(family.weights.normal.length ? "normal" : "italic");
  const available = [...new Set([...family.weights.normal, ...family.weights.italic])];
  for (const style of styles)
    if (!family.weights[style as "normal" | "italic"]?.length)
      throw new Error(`there's no style "${style}".`);
  let weights = list(options.weight);
  if (!weights.length)
    weights = family.isVariable ? ["variable"] : available.length === 1 ? [...available] : [];
  if (!weights.length) throw new Error(`it needs a weight, of ${available.join(", ")}.`);
  const isVariable = weights[0] === "variable";
  if (isVariable && !family.isVariable) throw new Error("it isn't a variable font.");
  for (const weight of weights)
    if (!isVariable && !available.includes(weight))
      throw new Error(`there's no weight "${weight}", only ${available.join(", ")}.`);
  if (options.axes?.length && !isVariable) throw new Error("only a variable font has axes.");

  const ranges = new Map<string, string>();
  if (isVariable)
    for (const tag of ["wght", ...(options.axes ?? [])]) {
      const range = family.axes.get(tag);
      if (range) ranges.set(tag, range);
      else if (tag !== "wght") throw new Error(`there's no axis "${tag}".`);
    }
  const hasItalic = styles.includes("italic");
  const tags = [...ranges.keys(), ...(hasItalic ? ["ital"] : [])];
  if (!isVariable && text(weights) !== '["400"]') tags.push("wght");
  tags.sort(byTag);
  const tuples = [...styles]
    .sort()
    .reverse()
    .flatMap((style) =>
      [...weights]
        .sort((a, b) => Number(a) - Number(b))
        .map((weight) =>
          tags
            .map((tag) =>
              tag === "ital" ? Number(style === "italic") : (ranges.get(tag) ?? weight),
            )
            .join(","),
        ),
    );
  const asked = tags.length ? `:${tags.join(",")}@${tuples.join(";")}` : "";
  return {
    url: `https://fonts.googleapis.com/css2?family=${name.replaceAll(" ", "+")}${asked}&display=${options.display ?? "swap"}`,
    weights,
    styles,
    isSerif: family.isSerif,
  };
}

/** Downloads something once, into a folder that outlives this run. */
async function download(url: string, file: string) {
  if (fs.existsSync(file)) return file;
  let failed: unknown;
  for (let tries = 0; tries < 3; tries++)
    try {
      const response = await fetch(url, { headers: { "user-agent": CHROME } });
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const part = `${file}.${process.pid}.part`;
      fs.writeFileSync(part, bytes);
      fs.renameSync(part, file);
      return file;
    } catch (error) {
      failed = error;
    }
  throw new Error("it couldn't be downloaded from Google.", { cause: failed });
}

async function google(
  name: string,
  options: Options,
  dir: string,
  warn: ((text: string) => void) | null,
  /** The characters that get a file of their own, which is the first. */
  first: string | null,
): Promise<Font> {
  const { url, weights, styles, isSerif } = googleUrl(name, options);
  const font: Font = {
    family: name,
    faces: [],
    preload: [],
    similar: isSerif ? "Times New Roman" : "Arial",
    weights,
    styles,
  };
  const slug = name.replaceAll(" ", "-").toLowerCase();
  const facesAt = async (url: string, all?: string) => {
    const sheet = await download(url, path.join(dir, `google-${hash(url)}.css`));
    const rules = [...fs.readFileSync(sheet, "utf8").matchAll(FACE)];
    return Promise.all(
      rules.map(async ([, subset = all ?? "", rule = ""]) => {
        const from = FONT_URL.exec(rule)![1]!;
        const stem = [slug, subset, hash(from)].join("-").replace(/[^\w-]/g, "");
        return { subset, rule, file: await download(from, path.join(dir, `${stem}.woff2`)) };
      }),
    );
  };
  try {
    const [files, small] = await Promise.all([
      facesAt(url),
      first ? facesAt(`${url}&text=${encodeURIComponent(first)}`, "first") : [],
    ]);
    const subsets = new Set(files.map(({ subset }) => subset));
    font.preload = [
      ...new Set(
        // The rest of Latin is only fetched for text that has it.
        [...files.filter(({ subset }) => !small.length || subset !== "latin"), ...small]
          .filter(({ subset }) => subset === "first" || options.subsets?.includes(subset))
          .map(({ file }) => file),
      ),
    ];
    // Of two rules with a character, browsers take the last. A space, which is what `load` asks for, is only in the small one.
    font.faces = [...files, ...small].map(({ rule, file }) =>
      (small.length ? rule.replace("U+0000-00FF", "U+00A1-00FF") : rule).replace(
        FONT_URL,
        urlFrom(dir, file),
      ),
    );
    const latin = files.filter(({ subset }) => subset === "latin");
    font.measured = nearest(latin.length ? latin : files, ({ rule }) => ({
      weight: /font-weight:\s*([^;]+)/.exec(rule)?.[1],
      style: /font-style:\s*([^;]+)/.exec(rule)?.[1],
    }))?.file;
    const wrong = options.subsets?.find((one) => !subsets.has(one));
    if (wrong)
      throw new TypeError(`there's no subset "${wrong}", only ${[...subsets].join(", ")}.`);
  } catch (error) {
    if (!warn || error instanceof TypeError) throw error;
    warn(`${name} couldn't be downloaded, so its fallback is shown.`);
  }
  if (options.preload !== false && !options.load && !options.subsets?.length)
    throw new Error("it needs subsets to preload, or preload: false.");
  return font;
}

function local(name: string, options: Options, dir: string, from: string): Font {
  const { src, declarations = [], display = "swap" } = options;
  const sources =
    typeof src === "string"
      ? [{ path: src, weight: list(options.weight)[0], style: list(options.style)[0] }]
      : (src ?? []);
  if (!sources.length) throw new Error("it needs a src.");
  const files = sources.map((one) => {
    const file = normalizePath(path.resolve(from, one.path));
    if (!fs.existsSync(file)) throw new Error(`${one.path} doesn't exist.`);
    return file;
  });
  const urls = files.map((file) => urlFrom(dir, file));
  const family = `${name}_${hash(urls.join())}`;
  const own = declarations.map(({ prop, value }) => `${prop}:${value};`).join("");
  const isFamily = declarations.find(({ prop }) => prop === "font-family");
  const faces = sources.map(({ weight, style }, i) => {
    const type = files[i]!.split(".").at(-1)!.toLowerCase();
    return [
      "@font-face{",
      own,
      isFamily ? "" : `font-family:'${family}';`,
      `src:${urls[i]} format("${FORMATS[type] ?? type}");`,
      `font-display:${display};`,
      weight ? `font-weight:${weight};` : "",
      style ? `font-style:${style};` : "",
      "}",
    ].join("");
  });
  return {
    family: isFamily?.value.replace(/^["']|["']$/g, "") ?? family,
    faces,
    preload: files,
    measured: files[sources.indexOf(nearest(sources, (one) => one)!)]!,
    similar: options.adjustFontFallback === "Times New Roman" ? "Times New Roman" : "Arial",
    weights: sources.length === 1 ? list(sources[0]!.weight) : [],
    styles: sources.length === 1 ? list(sources[0]!.style) : [],
  };
}

/** How far a face is from the one that text is most likely in: 400 and not italic. */
function distance({ weight = "400", style = "normal" }: { weight?: string; style?: string }) {
  const [from = 400, to = from] = weight
    .trim()
    .split(/\s+/)
    .map((one) => Number({ normal: 400, bold: 700 }[one] ?? one));
  return (
    (style.trim() === "normal" ? 0 : 1000) + (from <= 400 && to >= 400 ? 0 : Math.abs(from - 400))
  );
}

/** The face its fallback is measured by, the first of the nearest so the same one each build. */
const nearest = <T>(faces: T[], of: (face: T) => { weight?: string; style?: string }) =>
  faces.reduce<T | undefined>(
    (best, face) => (best === undefined || distance(of(face)) < distance(of(best)) ? face : best),
    undefined,
  );

/** A font the computer has, with the space of one that's still on its way. */
async function fallbackFace(family: string, file: string, similar: keyof typeof SIMILAR) {
  const { fromBuffer } = await import("@capsizecss/unpack");
  const font = await fromBuffer(fs.readFileSync(file));
  const other = SIMILAR[similar];
  const size = font.xWidthAvg / font.unitsPerEm / (other.xWidthAvg / other.unitsPerEm);
  const percent = (value: number) => `${(Math.abs(value) * 100).toFixed(2)}%`;
  const of = (value: number) => percent(value / (font.unitsPerEm * size));
  return `@font-face{font-family:'${family}';src:local("${similar}");ascent-override:${of(font.ascent)};descent-override:${of(font.descent)};line-gap-override:${of(font.lineGap)};size-adjust:${percent(size)}}`;
}
