// What `react` and `react-dom` are for packages, when none uses what React 19 added.
import compat from "preact/compat";

import { useSyncExternalStore } from "./store.js";

// @ts-expect-error Its types use `export =`.
export * from "preact/compat";
export { useSyncExternalStore };

export default /* @__PURE__ */ Object.assign({}, compat, { useSyncExternalStore });
