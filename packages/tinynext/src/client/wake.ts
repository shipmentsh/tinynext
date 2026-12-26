import { COMMANDS, NESTED, POINT, VISIBLE } from "virtual:tinynext/flags";

/** When a client component starts, if its file says: on first use, once it's on the screen, when the page is idle, or with the page. */
export type Start = "use" | "visible" | "idle" | "load";

/** A client component in the page, between its two comments, until it starts. */
export interface Place {
  first: Comment;
  last: Comment;
  /** A button clicked before it started, to click again once it has. */
  clicked?: HTMLElement | null;
  /** That click, for where it was. */
  click?: Event;
  /** What was used in it before what starts it was there. */
  used?: EventTarget | null;
  /** Of one in another's JSX: whether what it's in hides it. */
  isHidden?(): boolean;
  /** Whether the pointer went over it before what fetches its code was there. */
  hovered?: boolean;
  started?: boolean;
  /** Fetches what it needs. */
  near?(): void;
  /** Starts it. */
  use?(): void;
}

/** The button a click is on. Those the browser does something with itself aren't clicked again. */
function buttonAt(node: Element) {
  const button = node.closest<HTMLButtonElement>("button:not([popovertarget],[commandfor])");
  return button?.type === "button" || !button?.form ? button : null;
}

const places = new Map<Comment, Place>();
const EVENTS = ["pointerover", "pointerdown", "focusin", "keydown", "click"];

export function comments(within: Node) {
  const found: Comment[] = [];
  const walker = document.createTreeWalker(within, 128);
  while (walker.nextNode()) found.push(walker.currentNode as Comment);
  return found;
}

/** Its end, which isn't beside it when the browser moved its HTML, as it does with a <div> in a <p>. */
export function end(marker: Comment) {
  const name = "/" + marker.data.split("[")[0];
  let node: Node | null = marker;
  while (node && (node as Comment).data !== name) node = node.nextSibling;
  return node as Comment | null;
}

export const idle = () =>
  new Promise((done) =>
    "requestIdleCallback" in self
      ? requestIdleCallback(done, { timeout: 2000 })
      : setTimeout(done, 200),
  );

const follows = (one: Node, other: Node) => !!(one.compareDocumentPosition(other) & 4);

export function placeAt(node: EventTarget | null | undefined) {
  if (!(node instanceof Node)) return;
  for (const [first, place] of places)
    if (place.started || !first.isConnected) {
      places.delete(first);
      if (!places.size) toggle(false);
    } else if (follows(first, node) && follows(node, place.last)) return place;
}

function onEvent(event: Event) {
  const { type, target } = event;
  const place = placeAt(target);
  if (!place) return;
  if (type === "pointerover") {
    place.hovered = true;
    place.near?.();
  } else if (type === "click") {
    place.clicked = buttonAt(target as Element);
    if (POINT) place.click = event;
    // Only one in another's JSX has isHidden: what it's in hears the click once it starts.
    if (NESTED && place.clicked && place.isHidden) event.stopImmediatePropagation();
  } else {
    place.used = target;
    place.use?.();
  }
}

function toggle(on: boolean) {
  for (const event of EVENTS)
    (on ? addEventListener : removeEventListener)(event, onEvent, { capture: true, passive: true });
}

/** The place a client component starts in, which notices when it's used. */
export function placeOf(first: Comment, last: Comment): Place {
  if (!places.size) toggle(true);
  let place = places.get(first);
  if (!place) places.set(first, (place = { first, last }));
  return place;
}

/** Whether it has a button that only works with JavaScript in this browser. */
export function needsNow({ first, last }: Place) {
  if ("commandForElement" in HTMLButtonElement.prototype) return false;
  for (let node: Node = first; node !== last; node = node.nextSibling!)
    if (
      node instanceof Element &&
      (node.matches("[commandfor]") || node.querySelector("[commandfor]"))
    )
      return true;
  return false;
}

/** How far from the screen what starts there is fetched. */
export const NEAR = "200px";

/** Whether an element takes a place on the page. A dialog that's closed doesn't. */
export const hasBox = ({ x, y, width, height }: DOMRectReadOnly) => !!(x || y || width || height);

/** The elements of a client component. */
export function elements({ first, last }: Place) {
  const found: Element[] = [];
  for (let node = first.nextSibling; node && node !== last; node = node.nextSibling)
    if (node instanceof Element) found.push(node);
  return found;
}

/** Runs once a client component is on the screen, or this far from it. What has no box never is, such as a dialog that's closed, and runs the other. One in another's JSX waits for what hides it to show it. Returns what stops it. */
export function watch(place: Place, run: () => void, boxless: () => void, margin = "0px") {
  const observer = new IntersectionObserver(
    (entries) => {
      const seen = entries.some(({ isIntersecting }) => isIntersecting);
      if (!seen && entries.some(({ boundingClientRect }) => hasBox(boundingClientRect))) return;
      if (NESTED && !seen && place.isHidden?.()) return;
      observer.disconnect();
      (seen ? run : boxless)();
    },
    { rootMargin: margin },
  );
  const all = elements(place);
  for (const one of all) observer.observe(one);
  if (!all.length) boxless();
  return () => observer.disconnect();
}

/** For a page without a client component that has to start with it: fetches the rest of its script, the file first and what it imports, when one is on the screen or used, or the page is idle. With only those that start when they're seen, it's once one is near. Preact comes with the rest. */
export function wake([file, ...imports]: string[], starts: Record<string, Start>) {
  const load = () => import(/* @vite-ignore */ file!);
  const stops: (() => void)[] = [];
  let loading = 0;
  const fetchRest = () => {
    if (loading++) return;
    screen.disconnect();
    if (VISIBLE) for (const stop of stops) stop();
    for (const href of imports)
      document.head.append(
        Object.assign(document.createElement("link"), { rel: "modulepreload", href }),
      );
    load().catch(load).catch(reportError);
  };
  const whenIdle = () => void idle().then(fetchRest);
  const screen = new IntersectionObserver((entries) => {
    if (entries.some(({ isIntersecting }) => isIntersecting)) fetchRest();
  });
  for (const first of comments(document.body)) {
    if (!first.data.startsWith("$i")) continue;
    const start = starts[first.data.split('"')[1]!];
    const last = end(first);
    if (!VISIBLE || start !== "visible" || !last) whenIdle();
    // The rest says what's wrong with it.
    if (!last) continue;
    const place = placeOf(first, last);
    place.near = place.use = fetchRest;
    if (!start) for (const one of elements(place)) screen.observe(one);
    if (VISIBLE && start === "visible") stops.push(watch(place, fetchRest, whenIdle, NEAR));
    if (COMMANDS && needsNow(place)) fetchRest();
  }
}
