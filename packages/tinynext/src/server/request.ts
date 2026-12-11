import { request as readRequest, store } from "./store.js";

export interface Cookie {
  name: string;
  value: string;
}

export interface CookieOptions {
  domain?: string;
  expires?: Date | number;
  httpOnly?: boolean;
  maxAge?: number;
  path?: string;
  sameSite?: boolean | "lax" | "strict" | "none";
  secure?: boolean;
  partitioned?: boolean;
}

export function parseCookies(header: string | null) {
  const cookies = new Map<string, string>();
  for (const part of (header ?? "").split(/; */)) {
    const at = part.indexOf("=");
    if (at < 1) continue;
    const value = part.slice(at + 1);
    try {
      cookies.set(part.slice(0, at), decodeURIComponent(value));
    } catch {
      cookies.set(part.slice(0, at), value);
    }
  }
  return cookies;
}

function serialize(name: string, value: string, options: CookieOptions) {
  const { domain, expires, httpOnly, maxAge, path = "/", sameSite, secure, partitioned } = options;
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    domain && `Domain=${domain}`,
    expires !== undefined && `Expires=${new Date(expires).toUTCString()}`,
    maxAge !== undefined && `Max-Age=${maxAge}`,
    httpOnly && "HttpOnly",
    secure && "Secure",
    sameSite && `SameSite=${sameSite === true ? "strict" : sameSite}`,
    partitioned && "Partitioned",
  ]
    .filter(Boolean)
    .join("; ");
}

export class Cookies {
  readonly #cookies: Map<string, string>;

  constructor(
    header: string | null,
    readonly write: (cookie: string) => void,
  ) {
    this.#cookies = parseCookies(header);
  }

  get size() {
    return this.#cookies.size;
  }

  get(name: string): Cookie | undefined {
    const value = this.#cookies.get(name);
    return value === undefined ? undefined : { name, value };
  }

  getAll(name?: string): Cookie[] {
    return [...this.#cookies]
      .filter(([key]) => name === undefined || key === name)
      .map(([key, value]) => ({ name: key, value }));
  }

  has(name: string) {
    return this.#cookies.has(name);
  }

  set(
    ...args:
      | [name: string, value: string, options?: CookieOptions]
      | [cookie: Cookie & CookieOptions]
  ) {
    const [name, value, options = {}] =
      args.length === 1 ? ([args[0].name, args[0].value, args[0]] as const) : args;
    this.write(serialize(name, value, options));
    this.#cookies.set(name, value);
    return this;
  }

  /** As a Cookie header has them. */
  toString() {
    return [...this.#cookies]
      .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
      .join("; ");
  }

  delete(cookie: string | ({ name: string } & CookieOptions)) {
    const { name, ...options } = typeof cookie === "string" ? { name: cookie } : cookie;
    this.set(name, "", { ...options, maxAge: 0 });
    this.#cookies.delete(name);
    return this;
  }
}

/** The request's, with those set on the way. */
export function requestCookies(header: string | null) {
  const current = store();
  return new Cookies(header, (cookie) => {
    if (!current.writable)
      throw new Error("Cookies can be set in server actions and route handlers only.");
    current.setCookies.push(cookie);
  });
}

/** The URL of a NextRequest, which middleware copies to change. */
export class NextURL extends URL {
  clone() {
    return new NextURL(this);
  }
}

export class NextRequest extends Request {
  #cookies: Cookies | undefined;
  #url: NextURL | undefined;

  get nextUrl() {
    return (this.#url ??= new NextURL(this.url));
  }

  get cookies() {
    return (this.#cookies ??= new Cookies(this.headers.get("cookie"), () => {}));
  }
}

const READS = ["url", "nextUrl", "headers", "cookies", "body", "signal", "cf"] as const;

/** The request a route handler gets while the build runs it. Reading it puts the route in the Worker. */
export function buildRequest(url: URL) {
  const request = new NextRequest(url);
  for (const name of READS)
    Object.defineProperty(request, name, {
      get() {
        return readRequest(`request.${name}`);
      },
    });
  return request;
}
