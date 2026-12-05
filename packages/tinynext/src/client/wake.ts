/** A client component in the page, between its two comments, until it starts. */
export interface Place {
  first: Comment;
  last: Comment;
  /** A button clicked before it started, to click again once it has. */
  clicked: HTMLElement | null;
  /** Whether it was used before what starts it was there. */
  used: boolean;
  /** Whether the pointer went over it before what fetches its code was there. */
  hovered?: boolean;
  started: boolean;
  /** Fetches what it needs. */
  near(): void;
  /** Starts it. */
  use(): void;
}

/** Buttons the browser does something with itself aren't clicked again. */
const BUTTON = "button[type=button]:not([popovertarget],[commandfor])";

const places = new Map<Comment, Place>();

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

function placeAt(node: EventTarget | null) {
  if (!(node instanceof Node)) return;
  for (const [first, place] of places)
    if (place.started || !first.isConnected) places.delete(first);
    else if (follows(first, node) && follows(node, place.last)) return place;
}

function listen() {
  const on = (event: string, run: (place: Place, target: Element) => void) =>
    addEventListener(
      event,
      ({ target }) => {
        const place = placeAt(target);
        if (place) run(place, target as Element);
      },
      { capture: true, passive: true },
    );
  on("pointerover", (place) => {
    place.hovered = true;
    place.near();
  });
  for (const event of ["pointerdown", "focusin", "keydown"])
    on(event, (place) => {
      place.used = true;
      place.use();
    });
  on("click", (place, target) => {
    place.clicked = target.closest(BUTTON);
  });
}

/** The place a client component starts in, which notices when it's used. */
export function placeOf(first: Comment, last: Comment): Place {
  if (!places.size) listen();
  let place = places.get(first);
  if (!place)
    places.set(
      first,
      (place = {
        first,
        last,
        clicked: null,
        used: false,
        started: false,
        near() {},
        use() {},
      }),
    );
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

/** For a page whose client components all wait: fetches the rest of its script, the file first and what it imports, when the page is idle or one is used. Preact comes with the rest. */
export function wake([file, ...imports]: string[]) {
  const load = () => import(/* @vite-ignore */ file!);
  let loading = false;
  const fetchRest = () => {
    if (loading) return;
    loading = true;
    for (const href of imports)
      document.head.append(
        Object.assign(document.createElement("link"), { rel: "modulepreload", href }),
      );
    load().catch(load).catch(reportError);
  };
  const found = comments(document.body)
    .filter(({ data }) => data.startsWith("$i"))
    .flatMap((first) => {
      const last = end(first);
      return last ? [placeOf(first, last)] : [];
    });
  for (const place of found) place.near = place.use = fetchRest;
  if (found.some(needsNow)) fetchRest();
  else void idle().then(fetchRest);
}
