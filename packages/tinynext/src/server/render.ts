import { h, options } from "preact";
import type { ComponentChildren, FunctionComponent, VNode } from "preact";
import { renderToStringAsync } from "preact-render-to-string";
import { useContext } from "preact/hooks";
import { usesParams } from "virtual:tinynext/env";

import { ActionForm, isAction } from "../client/form.js";
import type { Action } from "../client/form.js";
import { collectHints } from "../client/hints.js";
import type { Rendered } from "../document.js";
import "./elements.js";
import { takeHead } from "./head.js";
import { Inside } from "./islands.js";
import { tag } from "./metadata.js";
import { maybeStore, reading, store } from "./store.js";
import { nameTransitions } from "./transition.js";

// Resource hints, such as those of next/image and react-dom's preload, go into the page's head.
collectHints((name, attributes) => {
  const lower = Object.entries(attributes).map(([key, value]) => [key.toLowerCase(), value]);
  maybeStore()?.hints.add(
    tag(name, Object.fromEntries(lower)) + (name === "script" ? "</script>" : ""),
  );
});

type Async = (props: object) => Promise<ComponentChildren>;
interface Pending {
  promise: Promise<void>;
  done: boolean;
  value?: ComponentChildren;
  failed?: { error: unknown };
}

const components = new WeakMap<Async, FunctionComponent>();

/** An async server component, as one that suspends until it's done. */
function suspending(type: Async) {
  let component = components.get(type);
  if (!component) {
    component = function (this: unknown, props) {
      // A social card's, which nothing of Preact renders.
      if (!this) return type(props) as ComponentChildren;
      const { started } = store();
      let byType = started.get(props) as Map<Async, Pending> | undefined;
      let pending = byType?.get(type);
      if (!pending) {
        const next: Pending = { done: false, promise: Promise.resolve() };
        next.promise = reading(() => type(props)).then(
          (value) => void Object.assign(next, { done: true, value }),
          (error: unknown) => void Object.assign(next, { done: true, failed: { error } }),
        );
        if (!byType) started.set(props, (byType = new Map()));
        byType.set(type, (pending = next));
      }
      if (!pending.done) throw pending.promise;
      if (pending.failed) throw pending.failed.error;
      return pending.value;
    };
    component.displayName = type.name;
    components.set(type, component);
  }
  return component;
}

/** Nothing runs in the browser for a form in a server component, so it needs somewhere to post to. */
function Form(props: Parameters<typeof ActionForm>[0]) {
  if (!useContext(Inside) && !(props.action as Action).$action)
    throw new Error("A form in a server component needs a server action, or that action's bind().");
  return h(ActionForm, props);
}

const previous = options.vnode;
options.vnode = (vnode) => {
  const { type } = vnode;
  const props = vnode.props as {
    action?: unknown;
    suppressHydrationWarning?: unknown;
  };
  if (typeof type === "function" && type.constructor.name === "AsyncFunction")
    vnode.type = suspending(type as unknown as Async);
  // React's own, which Preact would write as an attribute.
  if (typeof type === "string" && "suppressHydrationWarning" in props)
    delete props.suppressHydrationWarning;
  if (type === "form" && isAction(props.action)) vnode.type = Form as FunctionComponent;
  previous?.(vnode);
};

const MARKER = /<!--(\/?\$(?:[cinl]|s!?)[^>]*)-->/g;
const LIVE = /<!--\$l([^>]+)--><!--\$s!-->/g;

/** Names parts by their place, which no order of loading changes. */
function name(html: string) {
  const place: number[] = [];
  let next = 0;
  return html.replace(/<!--(\/?)\$l-->/g, (_, close: string) => {
    if (!close) {
      place.push(next);
      next = 0;
    }
    const marker = `<!--${close}$l${place.join("-")}-->`;
    if (close) next = place.pop()! + 1;
    return marker;
  });
}

/** Drops the markers nothing needs: Suspense outside client components, and parts that aren't live. */
function clean(html: string, live: string[]) {
  const inside: string[] = [];
  return html.replace(MARKER, (marker, text: string) => {
    const kind = text.startsWith("/") ? text[2]! : text[1]!;
    if (kind !== "l" && kind !== "s") {
      if (text.startsWith("/")) inside.pop();
      else inside.push(kind);
      return marker;
    }
    if (kind === "l") {
      if (!live.includes(text.slice(text.indexOf("l") + 1))) return "";
      return text.startsWith("/") ? "<!--/$l-->" : marker;
    }
    return /[in]/.test(inside.at(-1) ?? "") ? marker : "";
  });
}

export async function renderPage(
  tree: VNode,
  tags: string | Promise<string>,
  status: number,
): Promise<Rendered> {
  const current = store();
  // A component above the page, so an error in an async component reaches the caller.
  const Page = () => tree;
  const { rest, title } = takeHead(await renderToStringAsync(h(Page, null)), current.hints);
  const head = await tags;
  const html = nameTransitions(name(rest));
  const live = [...html.matchAll(LIVE)].map(([, id]) => id!);
  // One in a client component isn't a live part.
  if (html.split("<!--$s!-->").length > live.length + 1) current.caught.push(() => true);
  return {
    html: current.part ? html : clean(html, live),
    head:
      (title ? head.replace(/<title>[^<]*<\/title>/, "") : head) +
      title +
      [...current.hints].join(""),
    islands: [...current.islands],
    ...(usesParams && Object.keys(current.params).length && { params: current.params }),
    live,
    reads: [...current.reads],
    status,
  };
}

/** One live part of a page. */
export function cutPart(page: Rendered, id: string) {
  const open = `<!--$l${id}-->`;
  const start = page.html.indexOf(open);
  const end = page.html.indexOf(`<!--/$l${id}-->`, start);
  if (start < 0 || end < 0) return null;
  return clean(page.html.slice(start + open.length, end), []);
}
