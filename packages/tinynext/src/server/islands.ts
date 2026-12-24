import { Fragment, cloneElement, createContext, h, isValidElement } from "preact";
import type { ComponentChildren, FunctionComponent, VNode } from "preact";
import { use } from "preact/compat";
import { useContext } from "preact/hooks";
import { jsxTemplate } from "preact/jsx-runtime";

import type { Action } from "../client/form.js";
import { Ids } from "../client/ids.js";
import { Settled } from "../client/settled.js";
import { toJson } from "../document.js";
import { store } from "./store.js";

/** Whether this is inside a client component, whose own components hydrate with it. false in JSX passed to one, "unseen" in what it didn't render yet. */
export const Inside = createContext<boolean | "unseen" | null>(null);

export const mark = (text: string) => jsxTemplate([`<!--${text}-->`]);

type Props = Record<string, unknown>;

/** What a client component has: its id. And the props another one cloned it with. */
const CLIENT = "$client";
const ADDED = "$added";

/** A promise whose value is known in time only when something reads it. */
export interface Later {
  $now(): unknown;
}

const hasElement = (value: unknown): boolean =>
  isValidElement(value) || (Array.isArray(value) && value.some(hasElement));

interface SlotProps {
  $: { id: number; seen: Set<number>; jsx: ComponentChildren };
}

/** JSX passed to a client component: kept as HTML, between its own comments. */
function Slot({ $: { id, seen, jsx }, ...props }: SlotProps) {
  const first = !seen.has(id);
  seen.add(id);
  const [own, cloned] = isValidElement(jsx) ? withAdded(jsx as VNode<Props>, props) : [jsx];
  return h(
    Inside.Provider,
    { value: false },
    first && mark("$c" + id + (cloned ? toJson([cloned]) : "")),
    own,
    first && mark("/$c" + id),
  );
}

/** An element with the props a client component cloned it with, and what its own were before. */
function withAdded(element: VNode<Props>, props: Props): [VNode, Props?] {
  const { type, props: own } = element;
  const added = Object.entries(props).filter(([key, value]) => value !== own[key]);
  if (!added.length) return [element];
  if (typeof type === "function" && CLIENT in type)
    return [cloneElement(element, { [ADDED]: Object.fromEntries(added) } as Props)];
  const now: Props = {};
  const before: Props = {};
  for (const [key, value] of added) {
    if (typeof value === "function" || key === "ref") continue;
    now[key] = key === "children" ? h(Inside.Provider, { value: true }, value as string) : value;
    if (own[key] == null) before[key] = null;
    else if (typeof type === "string" && key !== "children") before[key] = own[key];
  }
  return [cloneElement(element, now), before];
}

/** JSX the client component didn't render yet, such as a closed dialog's. */
function Unseen({ seen, slots }: { seen: Set<number>; slots: Map<number, ComponentChildren> }) {
  return [...slots]
    .filter(([id]) => !seen.has(id))
    .map(([id, children]) =>
      h("template", { id: "$c" + id }, h(Inside.Provider, { value: "unseen" }, children)),
    );
}

const isPlainObject = (value: unknown): value is Props =>
  typeof value === "object" &&
  value !== null &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

/** Components reached through a `"use client"` export, such as Tabs.Trigger, by that name. Next.js lets only client components render them. */
export const parts = new WeakMap<object, string>();

function addParts(name: string, from: object) {
  for (const [key, value] of Object.entries(from))
    // One exported by its own name is a client component of its own.
    if (/^[A-Z]/.test(key) && typeof value === "function" && !(CLIENT in value))
      parts.set(value, `${name}.${key}`);
}

/** Wraps a `"use client"` export where the server renders it. `waits` says that it has a start of its own. */
export function island(id: string, name: string, component: unknown, waits?: boolean) {
  if (isPlainObject(component)) addParts(name, component);
  if (typeof component !== "function") return component;
  const Component = component as FunctionComponent<Record<string, unknown>>;
  // Not a component, but what other client components read.
  if ("Provider" in Component && "Consumer" in Component) return component;
  if (Component.constructor.name === "AsyncFunction")
    throw new Error(`${name} is a client component, so it can't be async.`);

  function Island({ [ADDED]: added, ...props }: Props) {
    const inside = useContext(Inside);
    if (inside === true) return h(Component, props);
    const current = store();
    const slots = new Map<number, ComponentChildren>();
    const seen = new Set<number>();
    const visiting = new Set<object>();

    /** [what the browser is sent, what renders now] */
    function send(value: unknown, at: string): [unknown, unknown] {
      if (hasElement(value)) {
        const slot = current.nextSlot++;
        slots.set(slot, value as ComponentChildren);
        const $ = { id: slot, seen, jsx: value as ComponentChildren };
        return [{ $c: slot }, h(Slot, { ...(isValidElement(value) && value.props), $ })];
      }
      if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0)))
        return [{ $t: "Number", $v: Object.is(value, -0) ? "-0" : String(value) }, value];
      if (value === null || ["string", "number", "boolean", "undefined"].includes(typeof value))
        return [value, value];
      if (typeof value === "function" && "$action" in value) {
        const { $action, $bound, $args } = value as Action;
        return [{ $a: $action, $b: $bound, $e: $args?.length ? $args : undefined }, value];
      }
      function typed(type: string, inner: unknown, make: (real: any) => unknown) {
        const [sent, real] = send(inner, at);
        return [{ $t: type, $v: sent }, make(real)] as [unknown, unknown];
      }
      if (value instanceof Date) return [{ $t: "Date", $v: +value }, value];
      if (typeof value === "object") {
        if (visiting.has(value)) throw new Error(`<${name}> has a circular reference in "${at}".`);
        visiting.add(value);
      }
      try {
        if (value instanceof Map)
          return typed("Map", [...(value as Map<unknown, unknown>)], (real) => new Map(real));
        if (value instanceof Set)
          return typed("Set", [...(value as Set<unknown>)], (real) => new Set(real));
        const { then, $now } = value as PromiseLike<unknown> & Partial<Later>;
        if (typeof then === "function") {
          if ($now) return typed("Promise", $now(), () => value);
          return typed("Promise", use(value as Promise<unknown>), Settled);
        }
        const list = Array.isArray(value);
        if (list || isPlainObject(value)) {
          // A key of our own.
          if (["$a", "$c", "$t"].some((key) => key in value))
            return typed("Object", Object.entries(value), Object.fromEntries);
          const sent: any = list ? [] : {};
          const real: any = list ? [] : {};
          for (const [key, item] of Object.entries(value))
            [sent[key], real[key]] = send(item, at ? `${at}.${key}` : key);
          return [sent, real];
        }
      } finally {
        if (typeof value === "object") visiting.delete(value);
      }
      const kind =
        typeof value === "object"
          ? (value.constructor?.name ?? "this object")
          : `a ${typeof value}`;
      throw new Error(
        `<${name}> is a client component and can't be sent ${kind} in "${at}". Only plain values, dates, maps, sets, promises, JSX and server actions can cross.`,
      );
    }

    const [sent, real] = send({ ...props }, "") as [object, typeof props];
    current.islands.add(id);
    const index = current.nextIsland++;
    // Preact finds what's between $s and /$s again when one starts after what it's in.
    const marker = `$${inside === null ? "i" : waits ? "sn" : "n"}${index}`;

    // What it's in could have a context it needs, so only the browser renders one that's unseen.
    const root =
      inside !== "unseen" &&
      h(
        Inside.Provider,
        { value: true },
        h(Ids, { ...real, ...(added as Props), $: { index, of: Component } }),
      );
    return h(
      Fragment,
      null,
      mark(marker + toJson([id, sent])),
      root,
      mark("/" + marker),
      h(Unseen, { seen, slots }),
    );
  }
  // What other client components read from it, such as Tabs.Panel.
  Object.setPrototypeOf(Island, Component);
  addParts(name, Component);
  Island.displayName = name;
  Object.assign(Island, { [CLIENT]: id });
  return Island;
}

/** A client component's id, or undefined for a server component. */
export const clientOf = (component: unknown) =>
  (component as Record<string, string | undefined> | undefined)?.[CLIENT];
