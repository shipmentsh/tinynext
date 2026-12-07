import MagicString from "magic-string";
import { parseSync } from "vite";
import type { Plugin } from "vite";

import { walkValues } from "./ast.js";
import type { Node } from "./ast.js";
import { runtime } from "./site.js";

// What preact/compat changes on elements, from its own source (compat/src/render.js and util.js).
const SVG_PROPS =
  /^(?:accent|alignment|arabic|baseline|cap|clip(?!PathU)|color|dominant|fill|flood|font|glyph(?!R)|horiz|image(?!S)|letter|lighting|marker(?!H|W|U)|overline|paint|pointer|shape|stop|strikethrough|stroke|text(?!L)|transform|underline|unicode|units|v|vector|vert|word|writing|x(?!C))[A-Z]/;
const UNITLESS =
  /^(-|f[lo].*[^se]$|g.{5,}[^ps]$|z|o[pr]|(W.{5})?[lL]i.*(t|mp)$|an|(bo|s).{4}Im|sca|m.{6}[ds]|ta|c.*[st]$|wido|ini|asp|fill|st)/;
const EVENTS: Record<string, string> = {
  onDoubleClick: "onDblClick",
  onFocus: "onFocusIn",
  onBlur: "onFocusOut",
};
const REACT_ONLY = /^(nativeEvent|persist|isPropagationStopped|isDefaultPrevented|defaultProps)$/;

interface Change {
  start: number;
  end: number;
  text: string;
}

const unwrap = (node: Node | null): Node | null =>
  node && /^TS(As|NonNull|Satisfies)|^Parenthesized/.test(node.type)
    ? unwrap(node.expression)
    : node;

/** The text a JSX attribute has, when it's written out. */
function literal(attribute: Node | undefined): unknown {
  if (!attribute) return undefined;
  const value = attribute.value as Node | null;
  if (!value) return true;
  const node = value.type === "JSXExpressionContainer" ? unwrap(value.expression) : value;
  return node?.type === "Literal" ? node.value : null;
}

/** A button's action, which may be a function. */
const isFormAction = (name: string, attribute: Node) =>
  name === "formAction" && typeof literal(attribute) !== "string";

/** Whether a style value can't be a number, so it needs no unit added. */
function isText(node: Node | null): boolean {
  const value = unwrap(node);
  if (!value) return false;
  switch (value.type) {
    case "Literal":
      return typeof value.value !== "number" || value.value === 0;
    case "TemplateLiteral":
      return true;
    case "ConditionalExpression":
      return isText(value.consequent) && isText(value.alternate);
    case "LogicalExpression":
      return isText(value.right) && (value.operator === "&&" || isText(value.left));
    case "BinaryExpression":
      return value.operator === "+" && (isText(value.left) || isText(value.right));
    case "Identifier":
      return value.name === "undefined";
    default:
      return false;
  }
}

/** What a file has to change for Preact core, or that it needs preact/compat, where that can't be told. */
export function analyze(file: string, code: string) {
  const changes: Change[] = [];
  let compat = false;
  let forms = false;
  let nextForm = false;

  function style(attribute: Node) {
    const value = unwrap(attribute.value?.expression ?? null);
    if (!value || value.type === "Literal") return [];
    if (value.type !== "ObjectExpression") return null;
    const units: Change[] = [];
    for (const property of value.properties as Node[]) {
      if (property.type !== "Property" || property.computed) return null;
      const name = String(property.key.name ?? property.key.value);
      if (UNITLESS.test(name) || isText(property.value)) continue;
      const number = unwrap(property.value)!;
      const negative =
        number.type === "UnaryExpression" &&
        number.operator === "-" &&
        number.argument.type === "Literal";
      if (!negative && number.type !== "Literal") return null;
      units.push({
        start: number.start,
        end: number.end,
        text: `"${code.slice(number.start, number.end)}px"`,
      });
    }
    return units;
  }

  /** Whether a form's action may be a function. */
  function posts({ attributes }: Node) {
    const action = attributes.find(({ name }: Node) => name?.name === "action");
    return action
      ? typeof literal(action) !== "string"
      : attributes.some(({ type }: Node) => type === "JSXSpreadAttribute");
  }

  function element(node: Node, tag: string) {
    const attributes = new Map<string, Node>();
    let spread = false;
    for (const attribute of node.attributes as Node[]) {
      if (attribute.type === "JSXSpreadAttribute") spread = true;
      else {
        attributes.set(attribute.name.name, attribute);
        // What's spread before these types can only hold an onChange that works the same.
        if (
          attribute.name.name === "type" &&
          /^(checkbox|radio|file)$/.test(String(literal(attribute)))
        )
          spread = false;
      }
    }
    if (spread && (tag === "input" || tag === "textarea" || tag === "select")) compat = true;
    const rename = (name: string, text: string) => {
      const at = attributes.get(name)!.name as Node;
      changes.push({ start: at.start, end: at.end, text });
    };
    const type = literal(attributes.get("type"));
    for (const [name, attribute] of attributes) {
      if (typeof name !== "string") continue;
      forms ||= isFormAction(name, attribute);
      const event = name.replace(/Capture$/, "");
      if (name === "style") {
        const units = style(attribute);
        if (units) changes.push(...units);
        else compat = true;
      } else if (EVENTS[event]) rename(name, EVENTS[event] + name.slice(event.length));
      else if (event === "onChange" && (tag === "input" || tag === "textarea")) {
        if (type === null) compat = true;
        else if (typeof type === "string" && /fil|che|rad/.test(type)) continue;
        else if (attributes.has("onInput")) compat = true;
        else rename(name, "onInput" + name.slice(event.length));
      } else if (name === "class" && attributes.has("className")) compat = true;
      else if (name === "defaultValue" && tag === "select") compat = true;
      else if (name === "multiple" && tag === "select") compat = true;
      else if (name === "defaultValue" && attributes.has("value")) compat = true;
      else if (
        name === "download" &&
        literal(attribute) !== "" &&
        typeof literal(attribute) !== "string"
      )
        compat = true;
      else if (name === "translate") compat = true;
      else if (!tag.includes("-") && SVG_PROPS.test(name))
        rename(name, name.replace(/[A-Z0-9]/g, "-$&").toLowerCase());
    }
    forms ||= tag === "form" && posts(node);
    if (tag === "noscript") compat = true;
  }

  function component(node: Node) {
    forms ||= nextForm && posts(node);
    for (const attribute of node.attributes as Node[]) {
      const name = attribute.name?.name as unknown;
      if (typeof name !== "string") continue;
      forms ||= isFormAction(name, attribute);
      compat ||=
        !!EVENTS[name.replace(/Capture$/, "")] ||
        /^(download|translate)$/.test(name) ||
        SVG_PROPS.test(name) ||
        (name === "style" && style(attribute)?.length !== 0);
    }
  }

  /** All of React, where a few names are used. */
  function react({ start, end, specifiers: [first, ...rest] }: Node) {
    if (first?.type !== "ImportDefaultSpecifier" || rest[0]?.type === "ImportNamespaceSpecifier")
      return;
    const names = rest.length && code.slice(rest[0].start, rest.at(-1).end);
    changes.push({
      start,
      end,
      text: `import * as ${first.local.name} from "react";${names ? `import { ${names} } from "react";` : ""}`,
    });
  }

  const { program, errors } = parseSync(file.replace(/\.js$/, ".jsx"), code);
  if (!errors.length) {
    for (const node of program.body as Node[])
      if (node.type === "ImportDeclaration" && node.importKind !== "type") {
        if (node.source.value === "react") react(node);
        nextForm ||= node.source.value === "next/form";
      }
    walkValues(program, (node, parent) => {
      if (
        node.type === "Identifier" &&
        REACT_ONLY.test(node.name) &&
        parent?.type === "MemberExpression" &&
        parent.property === node &&
        !parent.computed
      )
        compat = true;
      if (node.type !== "JSXOpeningElement") return;
      const tag = node.name.type === "JSXIdentifier" ? (node.name.name as string) : "";
      if (/^[a-z]/.test(tag)) element(node, tag);
      else component(node);
    });
  }
  return { changes, compat, forms };
}

/** Writes what React does differently the way Preact core has it, so the browser needs no compat. */
export const rewrites = (): Plugin => ({
  name: "tinynext:rewrites",
  enforce: "pre",
  apply: "build",
  sharedDuringBuild: true,
  applyToEnvironment: ({ name }) => name === "client",
  transform: {
    // Hooks and helpers without JSX can still use what only React has.
    filter: { id: { include: /\.m?[jt]sx?$/, exclude: "**/node_modules/**" } },
    handler(code, id) {
      const { changes, compat, forms } = analyze(id, code);
      if (!changes.length && !compat && !forms) return;
      const text = new MagicString(code);
      for (const { start, end, text: to } of changes) text.update(start, end, to);
      if (compat) text.prepend('import "preact/compat/client";');
      if (forms) text.prepend(`import ${JSON.stringify(runtime("client/forms"))};`);
      return { code: text.toString(), map: text.generateMap({ hires: true }) };
    },
  },
});
