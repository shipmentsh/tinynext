"use client";

import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";

import { useClicks } from "./frame";

export const hydrate = "use";

export function Inside({ id, children }: { id: string; children?: ReactNode }) {
  const [started, setStarted] = useState(false);
  const [text, setText] = useState("");
  const [at, setAt] = useState<number[]>([]);
  const own = useId();
  const clicks = useClicks();
  useEffect(() => setStarted(true), []);
  return (
    <>
      <button
        type="button"
        id={id}
        data-started={started || undefined}
        onClick={(event) => setAt([...at, event.clientX])}
      >
        {id} {at.length} at {at.at(-1) ?? "-"} of {clicks}
      </button>
      <label htmlFor={own}>{text || "nothing"}</label>
      <input id={own} onChange={(event) => setText(event.currentTarget.value)} />
      {children}
    </>
  );
}
