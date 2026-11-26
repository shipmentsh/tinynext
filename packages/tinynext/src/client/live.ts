const markers = new Map<string, Comment>();
const walker = document.createTreeWalker(document.body, 128);
while (walker.nextNode()) {
  const marker = walker.currentNode as Comment;
  if (marker.data.startsWith("$l")) markers.set(marker.data.slice(2), marker);
}

/** What `/_live` answers. */
export interface Live {
  to?: string;
  script?: string;
  parts?: Record<string, string>;
}

const query = new URLSearchParams({
  u: location.pathname + location.search,
  ids: [...markers.keys()].join(),
});

/** Fills the live parts of a static page. They keep their fallbacks when the request fails. */
fetch("/_live?" + query)
  .then(async (response) => {
    // The page isn't there after all, which only a request could tell.
    if (response.status === 404) {
      document.open();
      document.write(await response.text());
      return document.close();
    }
    if (!response.ok) return;
    const { to, script, parts } = (await response.json()) as Live;
    if (to) return location.replace(to);
    for (const id in parts) {
      const marker = markers.get(id)!;
      while ((marker.nextSibling as Comment).data !== "/$l") marker.nextSibling!.remove();
      marker.after(document.createRange().createContextualFragment(parts[id]!));
    }
    if (script) (await import(/* @vite-ignore */ script)).scan();
  })
  .catch(console.warn);
