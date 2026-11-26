import { NotFound, ReadsRequest, Redirect, maybeStore } from "../server/store.js";

export const RedirectType = { push: "push", replace: "replace" } as const;

export function redirect(to: string, _type?: "push" | "replace"): never {
  throw new Redirect(to, 307);
}

export function permanentRedirect(to: string, _type?: "push" | "replace"): never {
  throw new Redirect(to, 308);
}

export function notFound(): never {
  throw new NotFound();
}

/** For a catch that isn't meant for what this module throws. */
export function unstable_rethrow(error: unknown) {
  if (error instanceof Redirect || error instanceof NotFound || error instanceof ReadsRequest)
    throw error;
}

/** What a client component's hooks return while the server renders it. */
export function usePathname(): string {
  return maybeStore()?.url.pathname ?? "/";
}

export type ReadonlyURLSearchParams = Omit<URLSearchParams, "append" | "delete" | "set" | "sort">;

/** Empty until the browser has the page, since a static page has no search params. */
export function useSearchParams(): URLSearchParams {
  return new URLSearchParams();
}

export function useParams<T = Record<string, string | string[]>>(): T {
  return (maybeStore()?.params ?? {}) as T;
}

interface NavigateOptions {
  scroll?: boolean;
  transitionTypes?: string[];
}

export interface Router {
  push(href: string, options?: NavigateOptions): void;
  replace(href: string, options?: NavigateOptions): void;
  back(): void;
  forward(): void;
  refresh(): void;
  prefetch(href: string): void;
}

const nothing = () => {};

export function useRouter(): Router {
  return {
    push: nothing,
    replace: nothing,
    back: nothing,
    forward: nothing,
    refresh: nothing,
    prefetch: nothing,
  };
}
