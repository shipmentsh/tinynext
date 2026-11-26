export type Attributes = Record<string, string | undefined>;

let add = (name: string, attributes: Attributes) => {
  const element = document.createElement(name);
  for (const key in attributes)
    if (attributes[key] !== undefined) element.setAttribute(key, attributes[key]);
  // The server's HTML has those of the first render.
  if (![...document.head.children].some((one) => one.isEqualNode(element)))
    document.head.append(element);
};

/** On the server they go into the page's head. */
export const collectHints = (into: typeof add) => void (add = into);

export const prefetchDNS = (href: string) => add("link", { rel: "dns-prefetch", href });

export const preconnect = (href: string, options?: Attributes) =>
  add("link", { rel: "preconnect", href, ...options });

export const preload = (href: string | undefined, options: Attributes) =>
  add("link", {
    rel: "preload",
    href,
    ...(options.as === "font" && { crossOrigin: "" }),
    ...options,
  });

export const preloadModule = (href: string, options?: Attributes) =>
  add("link", { rel: "modulepreload", href, ...options });

export const preinit = (href: string, { as, ...options }: Attributes) =>
  as === "style"
    ? add("link", { rel: "stylesheet", href, ...options, precedence: undefined })
    : add("script", { src: href, async: "", ...options });

export const preinitModule = (href: string, options?: Attributes) =>
  add("script", { type: "module", src: href, async: "", ...options, as: undefined });
