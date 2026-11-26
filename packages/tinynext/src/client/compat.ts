// What `react` and `react-dom` are for packages, when one uses what React 19 added.
import compat from "preact/compat";

import * as react19 from "./react19.js";

// @ts-expect-error Its types use `export =`.
export * from "preact/compat";
export * from "./react19.js";
export {
  startTransition,
  useDeferredValue,
  useSyncExternalStore,
  useTransition,
} from "./react19.js";

export default /* @__PURE__ */ Object.assign({}, compat, react19);
