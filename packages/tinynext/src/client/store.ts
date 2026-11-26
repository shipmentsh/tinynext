import { useSyncExternalStore as useStore } from "preact/compat";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

const never = () => () => {};

/** Preact subscribes after it paints. What layout effects change would only be rendered then. */
export function useSyncExternalStore<T>(
  subscribe: (changed: () => void) => () => void,
  snapshot: () => T,
  serverSnapshot?: () => T,
): T {
  const value = useStore(never, snapshot, serverSnapshot);
  const shown = useRef({ value, snapshot });
  const [, update] = useState({});
  useLayoutEffect(() => {
    shown.current = { value, snapshot };
  });
  useLayoutEffect(() => {
    function isShown() {
      try {
        return Object.is(shown.current.value, shown.current.snapshot());
      } catch {
        return false;
      }
    }
    return subscribe(() => {
      if (!isShown()) update({});
    });
  }, [subscribe]);
  return value;
}
