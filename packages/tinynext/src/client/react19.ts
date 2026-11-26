// What React 19 has and preact/compat doesn't, or has otherwise.
import { useEffect, useState } from "preact/hooks";

export {
  requestFormReset,
  startTransition,
  useActionState,
  useFormStatus,
  useOptimistic,
  useTransition,
} from "./form.js";
export {
  preconnect,
  prefetchDNS,
  preinit,
  preinitModule,
  preload,
  preloadModule,
} from "./hints.js";
export { useSyncExternalStore } from "./store.js";
export { ViewTransition, addTransitionType } from "./transition.js";

/** In the browser it's the function itself, as in React. */
export const cache = <T>(fn: T) => fn;

/** It's for what's cached during a render, so there's none here. */
export const cacheSignal = () => null;

/** Preact renders at once, so only a first value differs. */
export function useDeferredValue<T>(value: T, initial?: T): T {
  const [first, setFirst] = useState(initial !== undefined);
  useEffect(() => setFirst(false), []);
  return first ? (initial as T) : value;
}
