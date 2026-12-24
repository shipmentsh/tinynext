/** A line of `_redirects`. */
export interface RedirectRule {
  from: RegExp;
  /** Whether it's for one path. */
  exact: boolean;
  to: string;
  status: number;
}

/** A path of `_headers` with the lines under it. */
export interface HeaderRule {
  from: RegExp;
  apply(headers: Headers): void;
}

/** `*` is any text, as `:splat`, and `:name` is a part of the path. */
function toRegExp(path: string) {
  const named = new Set<string>();
  const parts = new URL(path, "http://localhost").pathname.split(/(\*|:[A-Za-z]\w*)/);
  const source = parts.map((part, i) => {
    if (i % 2 === 0) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const name = part === "*" ? "splat" : part.slice(1);
    const text = part === "*" ? ".*" : "[^/]+";
    // The first has the name.
    if (named.has(name)) return text;
    named.add(name);
    return `(?<${name}>${text})`;
  });
  return new RegExp(`^${source.join("")}$`);
}

const linesOf = (text: string) => text.split(/\r?\n/).filter((line) => !/^\s*(#|$)/.test(line));

const STATUSES = [200, 301, 302, 303, 307, 308];

export function parseRedirects(text: string): RedirectRule[] {
  return linesOf(text).flatMap((line) => {
    const [from = "", to = "", status = "302"] = line.trim().split(/\s+/);
    if (!from.startsWith("/") || !to || !STATUSES.includes(Number(status))) return [];
    // Only the site's own files can be at another path.
    if (status === "200" && !/^\/(?!\/)/.test(to)) return [];
    const exact = !/[*:]/.test(from);
    return [{ from: toRegExp(from), exact, to, status: Number(status) }];
  });
}

/** Where a rule sends a URL, with the URL's search unless it has its own. */
export function redirectTo({ from, to }: RedirectRule, url: URL) {
  const groups = from.exec(url.pathname)?.groups ?? {};
  const filled = to.replace(/:([A-Za-z]\w*)/g, (all, name: string) => groups[name] ?? all);
  const isOwn = /^\/(?!\/)/.test(to);
  // What's in the path mustn't make it another site's.
  const at = isOwn ? new URL(url.origin + filled.replace(/^[/\\]+/, "/")) : URL.parse(filled, url);
  if (!at) return "/";
  at.search ||= url.search;
  return isOwn ? at.pathname + at.search + at.hash : at.href;
}

export function parseHeaders(text: string): HeaderRule[] {
  const rules: { from: string; lines: string[] }[] = [];
  for (const line of linesOf(text))
    if (/^\s/.test(line)) rules.at(-1)?.lines.push(line.trim());
    else rules.push({ from: line.trim(), lines: [] });
  return rules
    .filter(({ from }) => from.startsWith("/"))
    .map(({ from, lines }) => ({
      from: toRegExp(from),
      apply(headers) {
        for (const line of lines) {
          const [, off, name, value] = /^(!\s*)?([^:\s]+)\s*(?::\s*(.*))?$/.exec(line) ?? [];
          if (off) headers.delete(name!);
          // Cloudflare joins what rules set twice, and a page's own links go with those of the build.
          else if (name && value !== undefined)
            headers[/^link$/i.test(name) ? "append" : "set"](name, value);
        }
      },
    }));
}
