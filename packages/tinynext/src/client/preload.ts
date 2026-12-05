const has = (href: string) =>
  [...document.querySelectorAll<HTMLLinkElement>("link")].some((link) => link.href === href);

/** What Vite calls for import(): what the file imports is fetched alongside it, and its CSS is in before it runs. */
export function preload<T>(load: () => Promise<T>, files: string[] = []) {
  const css: Promise<unknown>[] = [];
  for (const file of files) {
    const href = new URL("/" + file, location.href).href;
    if (has(href)) continue;
    const style = file.endsWith(".css");
    const link = Object.assign(document.createElement("link"), {
      rel: style ? "stylesheet" : "modulepreload",
      href,
    });
    document.head.append(link);
    if (style) css.push(new Promise((done) => (link.onload = link.onerror = done)));
  }
  return Promise.all(css).then(load);
}
