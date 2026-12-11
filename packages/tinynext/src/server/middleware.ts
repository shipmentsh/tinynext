import { NextRequest, parseCookies } from "./request.js";
import { run } from "./store.js";
import type { Store } from "./store.js";

interface Condition {
  type: "header" | "cookie" | "query" | "host";
  key?: string;
  value?: string;
}

type Matcher = string | { source: string; has?: Condition[]; missing?: Condition[] };

interface Module {
  default?: Handler;
  middleware?: Handler;
  proxy?: Handler;
  config?: { matcher?: Matcher | Matcher[] };
}

type Handler = (
  request: NextRequest,
  event: { waitUntil(work: Promise<unknown>): void },
) => Response | void | null | undefined | Promise<Response | void | null | undefined>;

interface Pattern {
  source: string;
  test: RegExp;
  has: Condition[];
  missing: Condition[];
}

/** Where the request goes on to, once middleware lets it. */
type Next = (request: Request, url: URL) => Promise<Response>;

/** The site's middleware.ts or proxy.ts, which runs before what its matcher names. */
export function middleware(load: () => Promise<Module>, assets: string) {
  let loaded: Promise<{ handler: Handler; patterns: Pattern[] }> | undefined;
  const ready = () =>
    (loaded ??= load().then((module) => {
      const handler = module.proxy ?? module.middleware ?? module.default;
      if (typeof handler !== "function")
        throw new Error(
          "middleware.ts and proxy.ts export a function, as proxy, middleware or default.",
        );
      const matchers = [module.config?.matcher ?? "/:path*"].flat();
      return { handler, patterns: matchers.map(toPattern) };
    }));
  const skipped = new RegExp(`^/${assets}/`);

  /** Whether it may run for a path, without the request's headers to tell. */
  async function names(path: string) {
    const { patterns } = await ready();
    return !skipped.test(path) && patterns.some(({ test }) => test.test(path));
  }

  async function handle(request: Request, after: Store["after"], next: Next): Promise<Response> {
    const url = new URL(request.url);
    // A live part, or an action, is its page's.
    const page =
      url.pathname === "/_live"
        ? URL.parse(url.searchParams.get("u") ?? "/", url.origin)
        : url.pathname.startsWith("/_actions/")
          ? URL.parse(request.headers.get("referer") ?? "", url.origin)
          : url;
    const at = page?.origin === url.origin ? page : url;
    const { handler, patterns } = await ready();
    if (skipped.test(url.pathname) || !patterns.some((one) => matches(one, at, request)))
      return next(request, url);
    const asked = new NextRequest(request);
    const answer = await run({ request: asked, url, after }, async () =>
      handler(at === url ? asked : new NextRequest(at, { headers: asked.headers }), {
        waitUntil: (work) =>
          void after.push(async () => {
            await work;
          }),
      }),
    );
    const response = answer ?? new Response(null, { headers: { "x-middleware-next": "1" } });
    const { headers } = response;
    const rewrite = headers.get("x-middleware-rewrite");
    if (!rewrite && !headers.has("x-middleware-next")) {
      const location = headers.get("location");
      // A live part goes where its page would.
      return at !== url && url.pathname === "/_live" && location
        ? Response.json({ to: location }, { headers: { "cache-control": "private, no-store" } })
        : response;
    }

    const changed = headers.get("x-middleware-override-headers");
    // A name it lists without a value is deleted.
    const own = changed
      ? new Headers(
          changed.split(",").flatMap((name) => {
            const value = headers.get(`x-middleware-request-${name}`);
            return name && value !== null ? [[name, value] as [string, string]] : [];
          }),
        )
      : asked.headers;
    let to = rewrite ? new URL(rewrite, at) : url;
    if (rewrite && url.pathname === "/_live") {
      // The page was rewritten too, so its live parts are those of where it went.
      if (to.origin !== url.origin) return new Response(null, { status: 404 });
      const live = new URL(url);
      live.searchParams.set("u", to.pathname + to.search);
      to = live;
    }
    const { method, body } = asked;
    const onward =
      to === url && !changed
        ? asked
        : new Request(to, { method, headers: own, body, duplex: "half" } as RequestInit);
    const final = to.origin === url.origin ? await next(onward, to) : await fetch(onward);
    const merged = new Response(final.body, final);
    for (const [name, value] of headers)
      if (!name.startsWith("x-middleware-"))
        if (name === "set-cookie") merged.headers.append(name, value);
        else merged.headers.set(name, value);
    // A CDN in front would answer a page revalidate keeps without running this.
    if (!headers.has("cache-control") && merged.headers.get("cache-control")?.includes("s-maxage"))
      merged.headers.delete("cache-control");
    return merged;
  }

  /** Its matcher as RegExps, and as the globs Cloudflare takes, which may name more. */
  async function paths() {
    const { patterns } = await ready();
    const globs = patterns.map(({ source }) => {
      const dynamic = source.search(/[(:*]/);
      if (dynamic < 0) return source;
      const prefix = source.slice(0, dynamic).replace(/\/$/, "");
      return prefix ? `${prefix}*` : "/*";
    });
    return { globs, sources: patterns.map(({ test }) => test.source) };
  }

  return { names, handle, paths };
}

export type Middleware = ReturnType<typeof middleware>;

function matches({ test, has, missing }: Pattern, url: URL, request: Request) {
  if (!test.test(url.pathname)) return false;
  const holds = (condition: Condition) => {
    const { type, key = "", value } = condition;
    const found =
      type === "header"
        ? request.headers.get(key)
        : type === "cookie"
          ? parseCookies(request.headers.get("cookie")).get(key)
          : type === "query"
            ? url.searchParams.get(key)
            : url.hostname;
    const wanted = type === "host" ? (value ?? key) : value;
    return found != null && (wanted === undefined || new RegExp(`^(?:${wanted})$`).test(found));
  };
  return has.every(holds) && !missing.some(holds);
}

function toPattern(matcher: Matcher): Pattern {
  const {
    source,
    has = [],
    missing = [],
  } = typeof matcher === "string" ? { source: matcher } : matcher;
  return { source, test: new RegExp(toRegExp(source)), has, missing };
}

/** A matcher's path as Next.js reads it, as path-to-regexp does: `:name`, `:name*`, `:name+`, `:name?` and groups of regex. */
export function toRegExp(source: string) {
  let out = "";
  const optional = (group: string, modifier: string) => {
    if (!modifier) return void (out += group);
    // A slash before it goes with it.
    const slash = out.endsWith("/") ? "/" : "";
    if (slash) out = out.slice(0, -1);
    const one = `${slash}${group}`;
    out +=
      modifier === "?" ? `(?:${one})?` : `(?:${one}(?:/${group})*)${modifier === "*" ? "?" : ""}`;
  };
  /** The group that starts at `start`, as it's written. */
  const groupAt = (start: number) => {
    let depth = 0;
    for (let end = start; end < source.length; end++) {
      if (source[end] === "\\") end++;
      else if (source[end] === "(") depth++;
      else if (source[end] === ")" && !--depth) return source.slice(start, end + 1);
    }
    throw new Error(`The matcher ${source} has a ( without its ).`);
  };
  for (let i = 0; i < source.length;) {
    const char = source[i]!;
    const name = char === ":" ? /^:(\w+)/.exec(source.slice(i))?.[0] : undefined;
    if (char === "(" || name) {
      let group = "([^/]+?)";
      if (name) i += name.length;
      if (source[i] === "(") {
        group = groupAt(i);
        i += group.length;
      }
      const modifier = /[?*+]/.test(source[i] ?? "") ? source[i++]! : "";
      optional(group, modifier);
    } else if (char === "*") {
      out += ".*";
      i++;
    } else {
      out += /[.+?^${}|[\]\\)]/.test(char) ? `\\${char}` : char;
      i++;
    }
  }
  return `^${out}/?$`;
}
