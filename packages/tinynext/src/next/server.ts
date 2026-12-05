import { AsyncLocalStorage } from "node:async_hooks";

import { Cookies } from "../server/request.js";
import { read, store } from "../server/store.js";

export { NextRequest } from "../server/request.js";

// The JSON it holds, which only types read, as in Next.
export class NextResponse<_Body = unknown> extends Response {
  readonly cookies = new Cookies(null, (cookie) => this.headers.append("set-cookie", cookie));

  static override json<Body>(body: Body, init?: ResponseInit) {
    const made = Response.json(body, init);
    return new NextResponse<Body>(made.body, made);
  }

  static override redirect(url: string | URL, init: number | ResponseInit = 307) {
    const { status = 307, headers } = typeof init === "number" ? { status: init } : init;
    const response = new NextResponse(null, { status, headers });
    response.headers.set("location", String(url));
    return response;
  }
}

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
