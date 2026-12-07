import { useEffect, useMemo, useState } from "preact/hooks";

import type { Router } from "../../next/navigation.js";

function leave(to: string): never {
  location.replace(to);
  throw new Error(`Redirect to ${to}`);
}

export const redirect = leave;
export const permanentRedirect = leave;
export const RedirectType = { push: "push", replace: "replace" };
export const unstable_rethrow = () => {};

export function notFound(): never {
  throw new Error("notFound() only works while the server renders a page.");
}

/** Reads the URL now and whenever `history` changes it. */
function useUrl<T>(first: T, read: () => T) {
  const [value, setValue] = useState(first);
  useEffect(() => {
    const update = () => setValue(read);
    update();
    const { navigation } = window as unknown as { navigation?: EventTarget };
    if (navigation) {
      navigation.addEventListener("currententrychange", update);
      return () => navigation.removeEventListener("currententrychange", update);
    }
    addEventListener("popstate", update);
    return () => removeEventListener("popstate", update);
  }, []);
  return value;
}

const path = () => location.pathname;
const search = () => location.search;

export const usePathname = () => useUrl(path(), path);

export function useSearchParams() {
  const text = useUrl("", search);
  return useMemo(() => new URLSearchParams(text), [text]);
}

export const useParams = () =>
  useMemo((): unknown => {
    const script = document.querySelector("script[data-params]");
    return JSON.parse(script?.textContent ?? "{}");
  }, []);

const router: Router = {
  push: (href) => location.assign(href),
  replace: (href) => location.replace(href),
  back: () => history.back(),
  forward: () => history.forward(),
  refresh: () => location.reload(),
  prefetch: () => {},
};

export const useRouter = () => router;
