import { h } from "preact";
import type { AnchorHTMLAttributes, MouseEvent, ReactElement, Ref } from "react";
import { NAVIGATE } from "virtual:tinynext/flags";

interface Url {
  pathname?: string;
  query?: Record<string, string | number | boolean | (string | number)[] | undefined>;
  search?: string;
  hash?: string;
}

type Anchor = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">;

export interface LinkProps extends Anchor {
  href: string | URL | Url;
  /** false keeps the browser from fetching the page before a click. */
  prefetch?: boolean | null | "auto";
  replace?: boolean;
  scroll?: boolean;
  /** Called before the page is left. */
  onNavigate?: (event: { preventDefault(): void }) => void;
  transitionTypes?: string[];
  ref?: Ref<HTMLAnchorElement>;
}

export function toHref(href: LinkProps["href"]): string {
  if (typeof href === "string" || href instanceof URL) return String(href);
  const { pathname = "", query, search, hash } = href;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {}))
    for (const item of Array.isArray(value) ? value : [value])
      if (item !== undefined) params.append(key, String(item));
  const text = search || (params.size ? "?" + params : "");
  return pathname + text + (hash ? "#" + hash.replace(/^#/, "") : "");
}

const navigating =
  (onNavigate: NonNullable<LinkProps["onNavigate"]>, onClick: LinkProps["onClick"]) =>
  (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    const { defaultPrevented, metaKey, ctrlKey, shiftKey, altKey, currentTarget } = event;
    const { target } = currentTarget;
    if (!(
      defaultPrevented ||
      metaKey ||
      ctrlKey ||
      shiftKey ||
      altKey ||
      (target && target !== "_self")
    ))
      onNavigate(event);
  };

/** A link that's clicked leaves the page, so nothing here is ever pending. */
export const useLinkStatus = () => ({ pending: false });

export default function Link({
  href,
  prefetch,
  replace: _r,
  scroll: _s,
  transitionTypes: _t,
  onNavigate,
  ...rest
}: LinkProps) {
  return h("a", {
    ...rest,
    href: toHref(href),
    ...(NAVIGATE && onNavigate && { onClick: navigating(onNavigate, rest.onClick) }),
    ...(prefetch === false && { "data-no-prefetch": "" }),
  } as object) as ReactElement;
}
