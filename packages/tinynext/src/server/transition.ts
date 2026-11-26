import { Fragment, h } from "preact";
import type { ComponentChildren, VNode } from "preact";

import { escapeHtml, toJson } from "../document.js";
import { mark } from "./islands.js";
import { store } from "./store.js";

const TRANSITIONS = "<style>@view-transition{navigation:auto}</style>";

type Class = string | Record<string, string>;

interface Props {
  name?: string;
  children?: ComponentChildren;
  default?: Class;
  enter?: Class;
  exit?: Class;
  share?: Class;
  update?: Class;
}

/** React's ViewTransition, as the CSS the browser has for going from one page to the next. */
export function ViewTransition({ name, children, ...classes }: Props): VNode {
  const current = store();
  const named = [classes.default, classes.enter, classes.exit, classes.share]
    .map((one) => (typeof one === "object" ? one.default : one))
    .filter((one) => one && one !== "auto" && one !== "none");
  current.hints.add(TRANSITIONS);
  // One without a name or a class is part of the page, which fades.
  if (!name && !named.length) return h(Fragment, null, children);
  const id = name ?? `${current.url.pathname}-${current.nextTransition++}`;
  return h(Fragment, null, mark("$v" + toJson([id, [...new Set(named)].join(" ")])), children);
}

const MARKED = /<!--\$v([^>]*)-->((?:<!--[^>]*-->)*<[\w-]+)((?:\s[^\s=>]+(?:="[^"]*")?)*)/g;

const ident = (name: string) =>
  name.replace(/^\d|[^\w-]/gu, (char) => `\\${char.codePointAt(0)!.toString(16)} `);

/** Puts the names on the elements, in place of their markers. */
export function nameTransitions(html: string) {
  return html
    .replace(MARKED, (_, data: string, open: string, attributes: string) => {
      const [id, classes] = JSON.parse(data) as [string, string];
      const style = escapeHtml(
        `view-transition-name:${ident(id)};${classes && `view-transition-class:${classes};`}`,
      );
      return attributes.includes(' style="')
        ? open + attributes.replace(' style="', (start) => start + style)
        : `${open} style="${style}"${attributes}`;
    })
    .replace(/<!--\$v[^>]*-->/g, "");
}
