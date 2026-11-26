"use client";

import * as React from "react";
import { createPortal } from "react-dom";

const store = new Set<() => void>();
let total = 0;
const subscribe = (changed: () => void) => {
  store.add(changed);
  return () => store.delete(changed);
};

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>((props, ref) => (
  <input ref={ref} {...props} />
));

const Lazy = React.lazy(() => import("./lazy"));

function Total() {
  return <b>{React.useSyncExternalStore(subscribe, () => total)}</b>;
}

/** What's rendered before the browser paints, after a layout effect changes the store. */
export function Early() {
  const ref = React.useRef<HTMLParagraphElement>(null);
  const [shown, setShown] = React.useState(false);
  const [seen, setSeen] = React.useState("");
  React.useLayoutEffect(() => {
    if (!shown) return;
    total++;
    store.forEach((changed) => changed());
    queueMicrotask(() => setSeen(ref.current!.textContent!));
  }, [shown]);
  return (
    <>
      <button id="early" onClick={() => setShown(true)}>
        {seen}
      </button>
      <p ref={ref}>{shown && <Total />}</p>
    </>
  );
}

export const Uses = React.memo(function Uses() {
  const ref = React.useRef<HTMLInputElement>(null);
  const [text, setText] = React.useState("");
  const [mounted, setMounted] = React.useState(false);
  const count = React.useSyncExternalStore(
    subscribe,
    () => total,
    () => 0,
  );
  React.useEffect(() => setMounted(true), []);
  return (
    <div>
      <Input id="input" ref={ref} onChange={(event) => setText(event.currentTarget.value)} />
      <p id="text">{text}</p>
      <button
        id="store"
        style={{ width: 80 + count }}
        onClick={() => {
          total++;
          store.forEach((changed) => changed());
          ref.current?.focus();
        }}
      >
        {count}
      </button>
      <select id="chosen" defaultValue="two">
        <option>one</option>
        <option>two</option>
      </select>
      <React.Suspense fallback={<i>loading</i>}>
        <Lazy />
      </React.Suspense>
      {mounted && createPortal(<p id="portal">portal</p>, document.body)}
    </div>
  );
});
