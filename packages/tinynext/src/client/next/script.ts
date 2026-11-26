import { useEffect } from "preact/hooks";

import type { ScriptProps } from "../../next/script.js";

const added = new Map<string, Promise<void>>();

function add({
  src,
  children,
  dangerouslySetInnerHTML,
  strategy: _s,
  onLoad: _l,
  onReady: _r,
  onError: _e,
  ...rest
}: ScriptProps) {
  const script = document.createElement("script");
  for (const [key, value] of Object.entries(rest))
    if (value != null && value !== false)
      script.setAttribute(key, value === true ? "" : String(value));
  const loaded = new Promise<void>((resolve, reject) => {
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`${src} failed to load`));
    if (src) script.src = src;
    else {
      script.text = (dangerouslySetInnerHTML?.__html as string | undefined) ?? children ?? "";
      resolve();
    }
  });
  document.body.append(script);
  return loaded;
}

export default function Script(props: ScriptProps) {
  const { id, src, strategy, onLoad, onReady, onError } = props;
  useEffect(() => {
    const key = id ?? src ?? "";
    function load() {
      let loaded = key ? added.get(key) : undefined;
      if (!loaded) {
        added.set(key, (loaded = add(props)));
        void loaded.then(onLoad, () => {});
      }
      void loaded.then(onReady, onError ?? (() => {}));
    }
    const lazy = strategy === "lazyOnload" && (window.requestIdleCallback ?? setTimeout);
    if (!lazy) load();
    else if (document.readyState === "complete") lazy(load);
    else addEventListener("load", () => lazy(load), { once: true });
  }, []);
  return null;
}
