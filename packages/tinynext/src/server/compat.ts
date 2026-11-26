// What `react` and `react-dom` are for packages, where the server renders them.
import compat from "preact/compat";

import { collectHints } from "../client/hints.js";
import * as react19 from "../client/react19.js";
import { tag } from "./metadata.js";
import { Shared, maybeStore, reading } from "./store.js";
import { ViewTransition } from "./transition.js";

// @ts-expect-error Its types use `export =`.
export * from "preact/compat";
export * from "../client/react19.js";
export {
  startTransition,
  useDeferredValue,
  useSyncExternalStore,
  useTransition,
} from "../client/react19.js";
export { ViewTransition, cache };

collectHints((name, attributes) => {
  const lower = Object.entries(attributes).map(([key, value]) => [key.toLowerCase(), value]);
  maybeStore()?.hints.add(
    tag(name, Object.fromEntries(lower)) + (name === "script" ? "</script>" : ""),
  );
});

const RESULT = Symbol();

/** Runs a function once per render for the same arguments. */
function cache<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  return (...args) => {
    const current = maybeStore();
    if (!current) return fn(...args);
    let made = current.memo;
    for (const step of [fn, ...args]) {
      if (!made.has(step)) made.set(step, new Map());
      made = made.get(step) as Map<unknown, unknown>;
    }
    if (!made.has(RESULT)) {
      const result = reading(() => fn(...args));
      const shares = !current.request && result instanceof Promise;
      made.set(RESULT, shares ? Shared.resolve(result) : result);
    }
    return made.get(RESULT) as R;
  };
}

export default Object.assign({}, compat, react19, { ViewTransition, cache });
