import { dev } from "virtual:tinynext/env";

import type { Context } from "./routing.js";
import { sign, verify } from "./sign.js";
import { NotFound, Redirect, run, store } from "./store.js";

type Action = (...args: unknown[]) => unknown;

const MAX_BODY = 1000000;

/** In dev, the actions of the code that's loaded, by their ids. */
const loaded = new Map<string, Action>();

/** Marks an action with the id its POST endpoint has, and the arguments it's bound to, signed. */
const mark = (id: string, action: Action, bound: unknown[]): Action =>
  Object.assign(action, {
    $action: id,
    $bound: bound.length ? sign(bound) : undefined,
    $args: [],
    bind: (_: unknown, ...more: unknown[]) =>
      mark(id, (...rest) => action(...more, ...rest), [...bound, ...more]),
  });

/** What a `"use server"` export is compiled to. */
export function registerAction(id: string, action: unknown): unknown {
  if (typeof action !== "function") return action;
  if (dev) loaded.set(id, action as Action);
  return mark(id, action as Action, []);
}

/** Whether a page of this site sent it. Browsers that don't say send their origin. */
function isOwn({ headers }: Request, url: URL) {
  const from = headers.get("sec-fetch-site");
  return from ? from === "same-origin" : URL.parse(headers.get("origin") ?? "")?.host === url.host;
}

/** A form's arguments: those of the button, or of its form, then the form. */
async function fromForm(request: Request, url: URL) {
  const form = await request.formData();
  const field = (name: string) => {
    const value = url.searchParams.get(name) ?? form.get(name);
    form.delete(name);
    return typeof value === "string" ? value : null;
  };
  const bound = field("$bound");
  const added = field("$args");
  return { bound, args: [...(added ? (JSON.parse(added) as unknown[]) : []), form] };
}

/** POST /_actions/<file>/<name>: a form, with or without JavaScript, or a call with JSON arguments. */
export async function handleAction(
  { request, url, after }: Context,
  actions: Record<string, () => Promise<Record<string, unknown>>>,
) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (!isOwn(request, url)) return new Response(null, { status: 403 });
  const size = request.headers.get("content-length");
  if (size === null) return new Response(null, { status: 411 });
  if (Number(size) > MAX_BODY) return new Response(null, { status: 413 });

  const id = url.pathname.slice("/_actions/".length);
  const [file = "", name = ""] = id.split("/");
  const module = Object.hasOwn(actions, file) ? await actions[file]!() : undefined;
  // Dev only knows those of the project's own files before they're loaded.
  const action = module && Object.hasOwn(module, name) ? module[name] : loaded.get(id);
  if (typeof action !== "function" || !("$action" in action))
    return new Response(null, { status: 410 });

  const script = request.headers.get("x-action") === "1";
  let sent: { bound: unknown; args: unknown };
  try {
    sent = request.headers.get("content-type")?.includes("json")
      ? ((await request.json()) as typeof sent)
      : await fromForm(request, url);
  } catch {
    return new Response(null, { status: 400 });
  }
  const { bound, args } = sent;
  if (!Array.isArray(args) || !(bound == null || typeof bound === "string"))
    return new Response(null, { status: 400 });
  const signed = bound ? await verify(bound) : [];
  // Not what this build signed: a page from before a deploy, or changed in the browser.
  if (!signed) return new Response(null, { status: 410 });
  args.unshift(...signed);

  return run({ request, url, after, writable: true }, async () => {
    const answer = (body: object, location: string | null) => {
      const headers = new Headers({ "cache-control": "private, no-store" });
      for (const cookie of store().setCookies) headers.append("set-cookie", cookie);
      if (script) return Response.json(body, { headers });
      headers.set("location", location ?? request.headers.get("referer") ?? "/");
      return new Response(null, { status: 303, headers });
    };
    try {
      const value: unknown = await (action as unknown as Action)(...args);
      const reload = store().revalidate || store().setCookies.length > 0;
      return answer({ value, reload }, null);
    } catch (error) {
      if (error instanceof Redirect) return answer({ to: error.to }, error.to);
      if (error instanceof NotFound) return new Response(null, { status: 404 });
      throw error;
    }
  });
}
