"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";

/** Counts the clicks in it. */
export function Tally({ children }: { children: ReactNode }) {
  const [started, setStarted] = useState(false);
  const [clicks, setClicks] = useState(0);
  useEffect(() => setStarted(true), []);
  return (
    <section
      id="tally"
      data-started={started || undefined}
      data-clicks={clicks}
      onClick={() => setClicks(clicks + 1)}
    >
      {children}
    </section>
  );
}
