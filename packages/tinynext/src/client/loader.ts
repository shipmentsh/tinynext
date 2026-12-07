import { Component, h, hydrate, render } from "preact";
import type { ComponentChild, ComponentType, VNode } from "preact";
import { createRootFragment } from "preact-root-fragment";
import { ACTIONS, CATCH, DEV, IDS, LAZY, SLOTS, TYPES } from "virtual:tinynext/flags";

import { call } from "./call.js";
import { Ids } from "./ids.js";
import { Settled } from "./settled.js";
import { comments, end, idle, needsNow, placeOf } from "./wake.js";

type Props = Record<string, unknown>;
type Components = Record<string, ComponentType<Props>>;
type Loads = Record<string, () => Promise<ComponentType<Props>>>;
/** When a client component starts, if its file says: on first use, once it's on the screen, or when the page is idle. */
type Start = "use" | "visible" | "idle";

const components: Components = {};
const loads: Loads = {};
const starts: Record<string, Start> = {};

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
          return sent.$a ? call(sent.$a, sent.$b, sent.$e) : () => location.reload();
        if (TYPES && sent?.$t)
          return sent.$t === "Number" ? +sent.$v : new (types as any)[sent.$t](sent.$v);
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
      node = end(node as Comment)!;
    }
  }
  return out;
}

/** What's between two markers, as the element Preact renders into. */
function root(marker: Comment, last: Comment) {
  // Preact looks past comments, so the end is an empty text.
  const tail = new Text();
  last.before(tail);
  const nodes: Node[] = [];
  for (let node: Node = marker; node !== tail; node = node.nextSibling!) nodes.push(node);
  return fragment(nodes, tail);
}

/** Nodes, as the element Preact renders into. */
function fragment(nodes: Node[], tail: Text): any {
  const parent = tail.parentNode as Element & { moveBefore?: Element["insertBefore"] };
  return Object.assign(createRootFragment(parent, nodes as Element[]), {
    // What the package doesn't have yet (preactjs/preact-root-fragment#4).
    namespaceURI: parent.namespaceURI,
    moveBefore:
      parent.moveBefore &&
      ((node: Node, before: Node | null) => parent.moveBefore!(node, before || tail)),
  });
}

const reload = () => location.reload();

/** Shows the error.tsx around a client component in place of what it's in, when it fails. */
class Catch extends Component<{ around: Comment; children: VNode }, { failed?: boolean }> {
  override componentDidCatch(error: unknown) {
    this.setState({ failed: true });
    reportError(error);
    void fail(this.props.around, error).catch(reportError);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

async function fail(around: Comment, error: unknown) {
  const [id] = JSON.parse(around.data.slice(2) || "[]") as [string?];
  // Another one failed first.
  if (!id) return;
  around.data = "$e";
  await load([id]);
  const last = end(around)!;
  while (around.nextSibling !== last) around.nextSibling!.remove();
  const tail = new Text();
  last.before(tail);
  render(h(components[id]!, { error, reset: reload, retry: reload }), fragment([tail], tail));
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

/** Starts it once its first element is on the screen. */
function whenSeen(marker: Comment, last: Comment, run: () => void) {
  const first = marker.nextElementSibling;
  if (!first || first === last.nextElementSibling) return run();
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
    observer.disconnect();
    run();
  });
  observer.observe(first);
}

type Waiting = { ids: string[]; start: () => void };

/** Fetches them together, and starts one at a time so the page stays responsive. */
async function startLater(waiting: Waiting[]) {
  const loading = waiting.map(({ ids }) => load(ids));
  for (const [i, { start }] of waiting.entries()) {
    await loading[i]!.then(start).catch(reportError);
    await new Promise((done) => setTimeout(done));
  }
}

/** Hydrates each client component. Those with a library or a start of their own are fetched: what's on the screen first, then the rest in order, and when the page is idle those that wait to be used. */
export function scan() {
  const first: Promise<void>[] = [];
  const later: Waiting[] = [];
  const waiting: string[][] = [];
  /** The error.tsx each is in. */
  const catchers: Comment[] = [];
  // Where each is, measured before any starts and changes the page.
  const found = comments(document.body).flatMap((marker) => {
    const { data } = marker;
    if (CATCH && data.startsWith("$e")) catchers.push(marker);
    if (CATCH && data === "/$e") catchers.pop();
    const id = data.split('"')[1]!;
    if (!data.startsWith("$i") || !(components[id] || (LAZY && loads[id]))) return [];
    const last = end(marker);
    const around = catchers.at(-1);
    if (last) return [{ marker, last, data, id, around, seen: onScreen(marker, last) }];
    reportError(new Error("tinynext: a client component's HTML isn't valid where it is."));
    return [];
  });
  for (const { marker, last, data, id, around, seen } of found) {
    // Live parts scan again.
    marker.data = "";
    const run = () => {
      const made = element(data);
      hydrate(CATCH && around ? h(Catch, { around, children: made }) : made, root(marker, last));
    };
    if (!LAZY) {
      if (seen || DEV) run();
      else void idle().then(run).catch(reportError);
      continue;
    }
    const ids = needs(data);
    const start = starts[id];
    if (!ids.length && !start && seen) {
      run();
      continue;
    }
    const place = placeOf(marker, last);
    const go = () => {
      // A live part could have replaced it meanwhile.
      if (place.started || !marker.isConnected) return;
      place.started = true;
      run();
      place.clicked?.click();
    };
    let begun: Promise<void> | undefined;
    const begin = () => (begun ??= load(ids).then(go));
    place.near = () => void load(ids).catch(reportError);
    if (place.hovered) place.near();
    // Started in the same event when it's fetched already.
    place.use = () =>
      ids.every((one) => components[one]) ? go() : void begin().catch(reportError);
    if (place.used || needsNow(place)) first.push(begin().catch(reportError));
    else if (start === "use") waiting.push(ids);
    else if (start === "idle" || (!start && !seen)) later.push({ ids, start: go });
    else if (seen) first.push(begin().catch(reportError));
    else whenSeen(marker, last, place.use);
  }
  if (LAZY && (later.length || waiting.length))
    void Promise.all(first)
      .then(idle)
      .then(() => {
        for (const ids of waiting) void load(ids).catch(reportError);
        return startLater(later);
      });
}

export function start(own: Components, lazy?: Loads, starting?: Record<string, Start>) {
  Object.assign(components, own);
  if (LAZY) {
    Object.assign(loads, lazy);
    Object.assign(starts, starting);
  }
  scan();
}
