"use client";

import { useEffect, useState } from "react";

export const hydrate = "load";

export function Loaded({ id }: { id: string }) {
  const [started, setStarted] = useState(false);
  const [count, setCount] = useState(0);
  useEffect(() => setStarted(true), []);
  return (
    <button id={id} data-started={started || undefined} onClick={() => setCount(count + 1)}>
      {id} {count}
    </button>
  );
}
