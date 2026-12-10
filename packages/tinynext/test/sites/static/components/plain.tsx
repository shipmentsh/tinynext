"use client";

import { useEffect, useState } from "react";

export function Plain({ id }: { id: string }) {
  const [started, setStarted] = useState(false);
  const [count, setCount] = useState(0);
  useEffect(() => setStarted(true), []);
  return (
    <button id={id} data-started={started || undefined} onClick={() => setCount(count + 1)}>
      {id} {count}
    </button>
  );
}

/** What's on the screen comes after what's closed. */
export function Noted({ id }: { id: string }) {
  return (
    <>
      <dialog>note</dialog>
      <Plain id={id} />
    </>
  );
}
