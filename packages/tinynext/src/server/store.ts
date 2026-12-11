import { AsyncLocalStorage } from "node:async_hooks";

import type { Cookies } from "./request.js";

/** One render or one request. Nothing about a request is ever kept in module state. */
export interface Store {
  /** null while the build renders, when reading it makes a part live or a page dynamic. */
  request: Request | null;
  url: URL;
  params: Record<string, string | string[]>;
  /** What was read from the request, for messages. */
  reads: Set<string>;
  /** While building: whether something went on after a read that should have ended it. */
  caught: (() => boolean)[];
  /** Whether cookies can be set: in actions and route handlers. */
  writable: boolean;
  cookies?: Cookies;
  setCookies: string[];
  revalidate: boolean;
  /** Pages revalidatePath names, whose kept copies go. */
  forget: URL[];
  after: (() => Promise<void>)[];
  memo: Map<unknown, unknown>;
  /** Async components, by their props. */
  started: WeakMap<object, unknown>;
  nextIsland: number;
  nextSlot: number;
  nextTransition: number;
  /** Tags for the head, from preload() and the like. */
  hints: Set<string>;
  islands: Set<string>;
  /** Whether one live part is being rendered, so its markers are kept. */
  part: boolean;
  /** The least `revalidate` of the page and its layouts, in seconds. */
  keep?: number;
  /** A file's `dynamic` that keeps the page static: the request reads as empty, or stops the build. */
  dynamic?: "force-static" | "error";
}

const storage = new AsyncLocalStorage<Store>();

export function store() {
  const current = storage.getStore();
  if (!current)
    throw new Error("This function only works while a page, action or route handler runs.");
  return current;
}

export const maybeStore = () => storage.getStore();

export function run<T>(init: Partial<Store> & Pick<Store, "request" | "url">, fn: () => T): T {
  return storage.run(
    {
      params: {},
      reads: new Set(),
      caught: [],
      writable: false,
      setCookies: [],
      revalidate: false,
      forget: [],
      after: [],
      memo: new Map(),
      started: new WeakMap(),
      nextIsland: 0,
      nextSlot: 0,
      nextTransition: 0,
      hints: new Set(),
      islands: new Set(),
      part: false,
      ...init,
    },
    fn,
  );
}

const RECOVERABLE = Symbol.for("react.recoverable");

/** Thrown while building by anything that reads the request. Preact renders the nearest Suspense fallback. */
export class ReadsRequest extends Error {
  /** Whether a Suspense has it. */
  reached = false;
  constructor(readonly what: string) {
    super(
      `${what} needs a server. Use tinynext({ server: true }), or { workers: true } for Cloudflare Workers.`,
    );
  }
  get $$typeof() {
    this.reached = true;
    return RECOVERABLE;
  }
}

/** A component, or a function in cache(). */
interface Reader {
  /** Whether reading the request ended it. */
  ended?: boolean;
}

const readers = new AsyncLocalStorage<Reader>();

/** Runs what a read of the request should end, while building. */
export function reading<T>(fn: () => T): T {
  const reader: Reader = {};
  const made = readers.run(reader, fn);
  if (made instanceof Promise)
    made.catch((error: unknown) => {
      reader.ended = error instanceof ReadsRequest;
    });
  return made;
}

/** A promise that more than one component may wait for, and any of them catch. */
export class Shared<T> extends Promise<T> {
  static override get [Symbol.species]() {
    return Promise;
  }
  override then(...args: any[]): any {
    const reader = readers.getStore();
    const { caught } = store();
    super.then(undefined, (error: unknown) => {
      if (error instanceof ReadsRequest)
        caught.push(() => (reader ? !reader.ended : !error.reached));
    });
    return super.then(...args);
  }
}

export function request(what: string) {
  const { request, reads, caught, dynamic, url } = store();
  if (dynamic === "error") throw new Error(`${what} can't be read with dynamic = "error".`);
  // As in Next.js: no cookies, headers or search.
  if (dynamic === "force-static") return new Request(new URL(url.pathname, url));
  reads.add(what);
  if (request) return request;
  const error = new ReadsRequest(what);
  const reader = readers.getStore();
  caught.push(() => !reader?.ended && !error.reached);
  throw error;
}

/** The same as a promise, as Next.js has it. One that's never awaited mustn't end the build. */
export function read<T>(what: string, from: (request: Request) => T): Promise<T> {
  const promise = new Promise<T>((resolve) => resolve(from(request(what))));
  promise.catch(() => {});
  return promise;
}

export class Redirect extends Error {
  readonly to: string;

  constructor(
    to: string,
    readonly status: number,
  ) {
    super(`Redirect to ${to}`);
    // A header has nothing else.
    this.to = to.replace(/[^\x21-\x7e]+/g, encodeURIComponent);
    if (/^javascript:/i.test(URL.parse(to, "http://localhost")?.protocol ?? ""))
      throw new Error("A redirect can't be to a javascript: URL.");
  }
}

export class NotFound extends Error {
  constructor() {
    super("Not found");
  }
}

/** What after() has, and what that adds. */
export async function runAll(after: Store["after"]) {
  while (after.length) await Promise.all(after.splice(0).map((run) => run().catch(console.error)));
}
