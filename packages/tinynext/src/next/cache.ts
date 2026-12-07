import { store } from "../server/store.js";

/** In a server action: the page that called it loads again. */
export function refresh() {
  store().revalidate = true;
}

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Whether a path, or a route like `/blog/[slug]`, names this page or, as a layout, one around it. */
function covers(path: string, page: string, type?: "layout" | "page") {
  const want = path.split("/").filter((part) => part && !/^\(.*\)$/.test(part));
  const have = page.split("/").filter(Boolean).map(decode);
  for (const [i, part] of want.entries()) {
    if (/^\[\[?\.\.\./.test(part)) return true;
    if (i >= have.length || (!/^\[.+\]$/.test(part) && part !== have[i])) return false;
  }
  return type === "layout" || want.length === have.length;
}

/** There's no cache, so this only loads the page that called the action again. */
export function revalidatePath(path: string, type?: "layout" | "page") {
  const { request, url } = store();
  if (!request || !url.pathname.startsWith("/_actions/"))
    throw new Error("revalidatePath only works in a server action.");
  const from = request.headers.get("referer");
  if (from && !covers(path, new URL(from).pathname, type))
    throw new Error(
      `revalidatePath("${path}") names another page. tinynext has no cache, so it only loads the page that called the action again.`,
    );
  refresh();
}
