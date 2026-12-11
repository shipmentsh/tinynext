import { AsyncLocalStorage } from "node:async_hooks";

import { Cookies } from "../server/request.js";
import { read, store } from "../server/store.js";

export { NextRequest, NextURL } from "../server/request.js";
import type { NextRequest } from "../server/request.js";

// The JSON it holds, which only types read, as in Next.
export class NextResponse<_Body = unknown> extends Response {
  readonly cookies = new Cookies(null, (cookie) => this.headers.append("set-cookie", cookie));

  static override json<Body>(body: Body, init?: ResponseInit) {
    const made = Response.json(body, init);
    return new NextResponse<Body>(made.body, made);
  }

  /** In middleware: on to the page, with these headers on its request when `request` has them. */
  static next(init?: MiddlewareResponseInit) {
    return onward(new NextResponse(null, init), "x-middleware-next", "1", init);
  }

  /** In middleware: the page at another URL answers, under this one. */
  static rewrite(url: string | URL, init?: MiddlewareResponseInit) {
    return onward(new NextResponse(null, init), "x-middleware-rewrite", String(url), init);
  }

  static override redirect(url: string | URL, init: number | ResponseInit = 307) {
    const { status = 307, headers } = typeof init === "number" ? { status: init } : init;
    const response = new NextResponse(null, { status, headers });
    response.headers.set("location", String(url));
    return response;
  }
}

interface MiddlewareResponseInit extends ResponseInit {
  request?: { headers?: Headers };
}

// As Next.js has them, so packages that read them work.
function onward(
  response: NextResponse,
  name: string,
  value: string,
  init?: MiddlewareResponseInit,
) {
  response.headers.set(name, value);
  const headers = init?.request?.headers;
  if (headers) {
    response.headers.set("x-middleware-override-headers", [...headers.keys()].join(","));
    for (const [key, one] of headers) response.headers.set(`x-middleware-request-${key}`, one);
  }
  return response;
}

export interface NextFetchEvent {
  waitUntil(work: Promise<unknown>): void;
}

type Condition = { type: "header" | "cookie" | "query" | "host"; key?: string; value?: string };

export interface ProxyConfig {
  matcher?: string | (string | { source: string; has?: Condition[]; missing?: Condition[] })[];
}
export type MiddlewareConfig = ProxyConfig;

export type NextProxy = (
  request: NextRequest,
  event: NextFetchEvent,
) => Response | void | null | undefined | Promise<Response | void | null | undefined>;
export type NextMiddleware = NextProxy;

/** Makes what follows wait for a request. */
export const connection = () => read("connection()", () => {});

/** Runs once the response is sent. */
export function after(work: (() => unknown) | Promise<unknown>) {
  store().after.push(
    AsyncLocalStorage.bind(async () => {
      await (typeof work === "function" ? work() : work);
    }),
  );
}
