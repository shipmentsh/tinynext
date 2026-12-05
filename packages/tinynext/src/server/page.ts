import { Fragment, h } from "preact";
import type { ComponentChildren, VNode } from "preact";
import { tagsFor } from "virtual:tinynext/tags";

import { toDocument, toJson } from "../document.js";
import type { Rendered } from "../document.js";
import { clientOf, mark } from "./islands.js";
import type { Later } from "./islands.js";
import { head } from "./metadata.js";
import type { ImageFile } from "./metadata.js";
import { renderPage } from "./render.js";
import { fill } from "./routing.js";
import type { Module, Params, Route } from "./routing.js";
import { Shared, read, reading, request as readRequest, store } from "./store.js";
import { Suspense } from "./suspense.js";

const LOADING = /\/loading\.\w+$/;

/** A function that loads the page again, in the browser. */
const RELOAD = Object.assign(() => {}, { $action: "" });

export const HTML = "text/html; charset=utf-8";

const folder = (file: string) => file.slice(0, file.lastIndexOf("/"));

/** The page in its layouts, or what replaces it in the first `layouts` of them. */
export async function page(
  route: Route,
  params: Params,
  url: URL,
  status = 200,
  failed?: { digest: string },
) {
  function search() {
    const values: Record<string, string | string[]> = {};
    for (const key of new Set(url.searchParams.keys())) {
      const all = url.searchParams.getAll(key);
      values[key] = all.length > 1 ? all : all[0]!;
    }
    return values;
  }
  let found: Promise<object> | undefined;
  const props = {
    params: Promise.resolve(params),
    // Reading it is what makes a page dynamic, so it's only read when awaited.
    searchParams: {
      $now: () => (store().request ? search() : {}),
      then: (...args: Parameters<Promise<object>["then"]>) =>
        (found ??= Shared.resolve(read("searchParams", search))).then(...args),
    } satisfies Later & { then: unknown },
  };
  const layouts = await Promise.all(route.layouts.map((load) => load()));
  const own = await (failed ? route.error!.load() : route.load());
  layouts.forEach((module, i) => configure(module, route.files[i]!));
  configure(own, route.file);
  const above = failed ? layouts.slice(0, route.error!.layouts) : layouts;
  // An error.tsx that's a client component shows where it is when one fails in the browser.
  const catcher = !failed && route.error && clientOf((await route.error.load()).default);
  const catching = (inner: ComponentChildren) =>
    h(Fragment, null, mark(`$e${toJson([catcher])}`), inner, mark("/$e"));
  let tree: ComponentChildren = failed
    ? h(own.default, {
        // What went wrong stays on the server, as in Next.js. The digest finds it in the logs.
        error: { message: "This page failed to render.", digest: failed.digest },
        retry: RELOAD,
        reset: RELOAD,
      })
    : h(own.default, props);
  for (const [i, layout] of [...above.entries()].reverse()) {
    if (catcher && i === route.error!.layouts - 1) tree = catching(tree);
    tree = LOADING.test(route.files[i]!)
      ? h(Suspense, { fallback: h(layout.default, null) }, tree)
      : h(layout.default, { params: props.params, children: tree });
  }
  if (catcher && !route.error!.layouts) tree = catching(tree);
  const images = async (files: ImageFile[] = []) =>
    Promise.all(
      files.map(async ({ load, ...image }): Promise<ImageFile> => {
        if (!load) return image;
        const { alt, size, contentType = "image/png" } = await load();
        return { url: fill(image.url, params), type: contentType, ...size, alt };
      }),
    );
  const modules = [...above, ...(failed ? [] : [own])];
  async function metadata() {
    const { openGraph, twitter } = route.links;
    const links = {
      ...route.links,
      ...(openGraph && { openGraph: await images(openGraph) }),
      ...(twitter && { twitter: await images(twitter) }),
      path: url.pathname,
      leaf: route.files.findIndex((file) => folder(file) === folder(route.file)),
    };
    return reading(() => head(modules, props, links));
  }
  // Worked out while the page renders. A live part is only HTML.
  const tags = store().part ? "" : metadata();
  if (tags) tags.catch(() => {});
  const rendered = await renderPage(tree as VNode, tags, status);
  if (!catcher) return rendered;
  // A page without client components doesn't need it.
  if (rendered.islands.length) rendered.islands.push(catcher);
  else rendered.html = rendered.html.replace(/<!--\/?\$e[^>]*-->/g, "");
  return rendered;
}

export const document = (route: Route, rendered: Rendered) =>
  new Response(toDocument(rendered, tagsFor(route, rendered)), {
    status: rendered.status,
    headers: { "content-type": HTML, "cache-control": "private, no-store" },
  });

const UNSUPPORTED = ["revalidate", "dynamicParams", "generateSitemaps"];

/** What Next.js has in a route's exports. */
export function configure(module: Module, file: string) {
  if (module.dynamic === "force-dynamic" || module.revalidate === 0)
    readRequest('dynamic = "force-dynamic"');
  else if (module.dynamic === "force-static" || module.dynamic === "error")
    store().dynamic = module.dynamic;
  else if (module.dynamic !== undefined && module.dynamic !== "auto")
    throw new Error(`${file}: dynamic = ${JSON.stringify(module.dynamic)} isn't supported.`);
  for (const name of UNSUPPORTED)
    if (module[name]) throw new Error(`${file}: ${name} isn't supported.`);
}
