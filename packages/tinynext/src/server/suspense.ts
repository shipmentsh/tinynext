import { Fragment, h } from "preact";
import type { ComponentChildren, VNode } from "preact";
import { Suspense as Boundary } from "preact/compat";
import { useContext } from "preact/hooks";

import { Inside, mark } from "./islands.js";

/** React's Suspense, with markers around it so a part that reads the request can be filled in later. */
export function Suspense(props: {
  children?: ComponentChildren;
  fallback?: ComponentChildren;
}): VNode {
  const boundary = h(Boundary, props as { fallback: ComponentChildren }) as VNode;
  return useContext(Inside) ? boundary : h(Fragment, null, mark("$l"), boundary, mark("/$l"));
}
