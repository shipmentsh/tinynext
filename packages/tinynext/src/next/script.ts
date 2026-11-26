import { Fragment, h } from "preact";
import { useContext } from "preact/hooks";
import type { ReactElement, ScriptHTMLAttributes } from "react";

import { toRaw } from "../document.js";
import { Inside } from "../server/islands.js";

export interface ScriptProps extends Omit<
  ScriptHTMLAttributes<HTMLScriptElement>,
  "onLoad" | "onError"
> {
  src?: string;
  id?: string;
  strategy?: "beforeInteractive" | "afterInteractive" | "lazyOnload";
  children?: string;
  onLoad?: () => void;
  onReady?: () => void;
  onError?: (error: unknown) => void;
}

export default function Script({
  strategy = "afterInteractive",
  children,
  dangerouslySetInnerHTML,
  onLoad: _l,
  onReady: _r,
  onError: _e,
  ...rest
}: ScriptProps): ReactElement | null {
  // In a client component, the browser's version adds it.
  if (useContext(Inside)) return null;
  const html = (dangerouslySetInnerHTML?.__html as string | undefined) ?? children;
  const props: object = {
    ...rest,
    ...(html !== undefined && { dangerouslySetInnerHTML: { __html: toRaw("script", html) } }),
  };
  if (strategy !== "lazyOnload")
    return h("script", {
      ...props,
      ...(rest.src && strategy === "afterInteractive" && { defer: true }),
    }) as ReactElement;
  // Kept as text, then turned into a script once the page is idle.
  return h(
    Fragment,
    null,
    h("script", { ...props, type: "text/lazy" }),
    h("script", { dangerouslySetInnerHTML: { __html: LAZY } }),
  ) as ReactElement;
}

const LAZY = `(s=>{let d=document.createElement("script");for(let a of s.attributes)a.name!="type"&&d.setAttribute(a.name,a.value);d.text=s.text;let f=()=>(self.requestIdleCallback||setTimeout)(()=>s.replaceWith(d));document.readyState=="complete"?f():addEventListener("load",f)})(document.currentScript.previousElementSibling)`;
