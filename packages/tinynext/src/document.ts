const tag = (name: string) => new RegExp(`<${name}(?:\\s(?:"[^"]*"|[^">])*)?>`);

/** What one page render gives the build or the Worker, before scripts and styles are added. */
export interface Rendered {
  html: string;
  head: string;
  islands: string[];
  /** The route's params, when useParams() needs them in the browser. */
  params?: Record<string, string | string[]>;
  live: string[];
  /** What the live parts read. */
  reads: string[];
  status: number;
}

export interface Tags {
  head: string;
  foot: string;
}

/** What the server adds to a page it renders. */
export interface PageTags extends Tags {
  /** The script of its live parts. */
  part?: string;
  /** Its styles and fonts, as a `Link` header. */
  link?: string;
}

export const escapeHtml = (text: unknown) =>
  String(text).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** JSON that can't end the comment or script it's in. */
export const toJson = (value: unknown) =>
  JSON.stringify(value).replace(
    /[<>]|-(?=-)/g,
    (char) => "\\u00" + char.charCodeAt(0).toString(16),
  );

/** A script's or a style's text, which can't end it or start another. As in React. */
export const toRaw = (type: string, text: string) =>
  text.replace(RegExp(`(</?)(s)(?=${type.slice(1)})`, "gi"), (_, open: string, s: string) => {
    const code = s.charCodeAt(0).toString(16);
    return open + (type === "script" ? "\\u00" + code : `\\${code} `);
  });

/** The whole HTML of a page: metadata first in `<head>`, its data and scripts last in `<body>`. */
export function toDocument(page: Rendered, tags: Tags) {
  let html = page.html;
  if (!/<head[\s>]/.test(html)) html = html.replace(tag("html"), "$&<head></head>");
  const open = tag("head").exec(html);
  const top = open ? open.index + open[0].length : 0;
  const head = html.indexOf("</head>", top);
  const foot = html.lastIndexOf("</body>");
  if (top === 0 || head < 0 || foot < 0)
    throw new Error("The root layout needs <html> and <body>.");
  const params =
    page.params && `<script type="application/json" data-params>${toJson(page.params)}</script>`;
  return [
    "<!doctype html>",
    html.slice(0, top),
    page.head,
    html.slice(top, head),
    tags.head,
    html.slice(head, foot),
    params,
    tags.foot,
    html.slice(foot),
  ].join("");
}
