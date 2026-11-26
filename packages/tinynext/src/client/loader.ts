import { h, hydrate } from "preact";
import type { ComponentChild, ComponentType, VNode } from "preact";
import { createRootFragment } from "preact-root-fragment";
import { ACTIONS, IDS, LAZY, SLOTS, TYPES } from "virtual:tinynext/flags";

import { call } from "./call.js";
import { Ids } from "./ids.js";
import { Settled } from "./settled.js";

type Props = Record<string, unknown>;
type Components = Record<string, ComponentType<Props>>;
type Loads = Record<string, () => Promise<ComponentType<Props>>>;

const components: Components = {};
const loads: Loads = {};

/** What an element needs that isn't fetched yet. */
const missing = new Set<string>();

const types = {
  Date,
  Map,
  Set,
  Promise: Settled,
  Object: function (entries: [string, unknown][]) {
    return Object.fromEntries(entries);
  },
};

/** A prop as the component gets it: JSX is read back from the page. */
const revive =
  SLOTS || ACTIONS || TYPES
    ? (_: string, sent: any): unknown => {
        if (SLOTS && sent?.$c != null) return slot("$c" + sent.$c);
        if (ACTIONS && sent?.$a != null)
          return sent.$a ? call(sent.$a, sent.$b) : () => location.reload();
        if (TYPES && sent?.$t) return new (types as any)[sent.$t](sent.$v);
        return sent;
      }
    : undefined;

/** From its marker: $i, or $n in another's JSX, with its index, then its id and props. */
function element(data: string): VNode {
  const at = data.indexOf("[");
  const [id, props] = JSON.parse(data.slice(at), revive) as [string, Props];
  if (LAZY && !components[id]) missing.add(id);
  const of = components[id]!;
  return (IDS ? h(Ids, { ...props, $: { index: +data.slice(2, at), of } }) : h(of, props)) as VNode;
}

function comments(within: Node) {
  const found: Comment[] = [];
  const walker = document.createTreeWalker(within, 128);
  while (walker.nextNode()) found.push(walker.currentNode as Comment);
  return found;
}

function end(marker: Comment) {
  const name = "/" + marker.data.split("[")[0];
  let node = marker;
  while (node.data !== name) node = node.nextSibling as Comment;
  return node;
}

/** Where slots are now: in the page, or in the template of the one they're in. */
let scope: Document | DocumentFragment = document;

/** An element on its own is one a client component can add props to. */
const alone = (found: ComponentChild[]) => (found.length > 1 ? found : found[0]);

function slot(name: string) {
  const marker = comments(scope).find(({ data }) => data.split("[")[0] === name);
  if (marker) {
    const found = alone(read(marker.nextSibling, end(marker)));
    const added = marker.data.slice(name.length);
    const props = (found as VNode<Props> | undefined)?.props;
    if (added && props)
      for (const [key, own] of Object.entries(JSON.parse(added)[0])) {
        delete props[key];
        delete props[key.toLowerCase()];
        if (own !== null) props[key] = own;
      }
    return found;
  }
  const template = scope.getElementById(name) as HTMLTemplateElement | null;
  if (!template) return null;
  const outer = scope;
  scope = template.content;
  const found = alone(read(scope.firstChild, null));
  scope = outer;
  return found;
}

/** A node's own property. A form has its fields as properties too, such as one named "id". */
const get = (node: Node, name: string): any => Reflect.get(Element.prototype, name, node);

/** HTML from the server, as vnodes Preact can hydrate over it. */
function read(node: Node | null, last: Node | null) {
  const out: ComponentChild[] = [];
  for (; node && node !== last; node = get(node, "nextSibling")) {
    const type = get(node, "nodeType");
    if (type === 3) out.push((node as Text).data);
    else if (type === 1) {
      if (get(node, "id").startsWith("$c")) continue;
      const attributes: Props = {};
      for (const { name, value } of get(node, "attributes"))
        // A handler that's text is no prop, and stays an attribute in capitals.
        attributes[name === "class" ? "className" : name.replace(/^on/, "ON")] =
          !value && typeof (node as any)[name] === "boolean" ? true : value;
      const of = get(node, "localName");
      const inner = of === "template" ? (node as HTMLTemplateElement).content : node;
      const children = alone(read(get(inner, "firstChild"), null));
      if (children) attributes.children = children;
      out.push(h(of, attributes));
    } else if ((node as Comment).data.startsWith("$n")) {
      out.push(element((node as Comment).data));
      node = end(node as Comment);
    }
  }
  return out;
}

/** What's between two markers, as the element Preact renders into. */
function root(marker: Comment, last: Comment): any {
  const parent = marker.parentNode as Element & { moveBefore?: Element["insertBefore"] };
  // Preact looks past comments, so the end is an empty text.
  const tail = new Text();
  last.before(tail);
  const nodes: Node[] = [];
  for (let node: Node = marker; node !== tail; node = node.nextSibling!) nodes.push(node);
  return Object.assign(createRootFragment(parent, nodes as Element[]), {
    // What the package doesn't have yet (preactjs/preact-root-fragment#4).
    namespaceURI: parent.namespaceURI,
    moveBefore:
      parent.moveBefore &&
      ((node: Node, before: Node | null) => parent.moveBefore!(node, before || tail)),
  });
}

/** What has to be fetched before it starts. */
function needs(data: string) {
  element(data);
  const ids = [...missing];
  missing.clear();
  return ids;
}

/** Tries again once when it fails. */
const load = (ids: string[]) =>
  Promise.all(ids.map(async (id) => (components[id] ??= await loads[id]!().catch(loads[id]))));

/** What has no box counts, such as a dialog that's closed. */
function onScreen(marker: Comment, last: Comment) {
  const first = marker.nextElementSibling;
  if (!first || first === last.nextElementSibling) return true;
  const { top, bottom } = first.getBoundingClientRect();
  return top < innerHeight && bottom >= 0;
}

/** Clicks a button again that was clicked before its part started, unless the browser did something itself. */
function repeatClick(marker: Comment, last: Comment, start: () => void) {
  let clicked: HTMLElement | null = null;
  const onclick = ({ target }: Event) => {
    clicked = (target as Element).closest("button[type=button]:not([popovertarget],[commandfor])");
  };
  for (let node: ChildNode = marker; node !== last; node = node.nextSibling!)
    Object.assign(node, { onclick });
  return () => {
    start();
    clicked?.click();
  };
}

const idle = () =>
  new Promise((done) =>
    "requestIdleCallback" in self
      ? requestIdleCallback(done, { timeout: 2000 })
      : setTimeout(done, 200),
  );

type Waiting = { ids: string[]; start: () => void };

/** Fetches them together, and starts one at a time so the page stays responsive. */
async function startLater(waiting: Waiting[]) {
  const loading = waiting.map(({ ids }) => load(ids));
  for (const [i, { start }] of waiting.entries()) {
    await loading[i]!.then(start).catch(reportError);
    await new Promise((done) => setTimeout(done));
  }
}

/** Hydrates each client component. Those with a library are fetched: what's on the screen first, then the rest in order. */
export function scan() {
  const first: Promise<void>[] = [];
  const later: Waiting[] = [];
  for (const marker of comments(document.body)) {
    const { data } = marker;
    const id = data.split('"')[1]!;
    if (!data.startsWith("$i") || !(components[id] || (LAZY && loads[id]))) continue;
    const last = end(marker);
    // Live parts scan again.
    marker.data = "";
    const start = () => {
      // A live part could have replaced it meanwhile.
      if (!LAZY || marker.isConnected) hydrate(element(data), root(marker, last));
    };
    const ids = LAZY ? needs(data) : [];
    if (!LAZY || !ids.length) {
      start();
      continue;
    }
    const startLate = repeatClick(marker, last, start);
    if (!onScreen(marker, last)) later.push({ ids, start: startLate });
    else first.push(load(ids).then(startLate).catch(reportError));
  }
  if (LAZY && later.length)
    void Promise.all(first)
      .then(idle)
      .then(() => startLater(later));
}

export function start(own: Components, lazy?: Loads) {
  Object.assign(components, own);
  if (LAZY) Object.assign(loads, lazy);
  scan();
}
