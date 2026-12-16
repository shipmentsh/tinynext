import { h } from "preact";

import NotFound from "./not-found.js";

/** Next.js's own 404 page for an app without a root layout of its own, in its default one. */
export default function GlobalNotFound() {
  return h("html", null, h("body", null, h(NotFound, null)));
}
