"use client";

import { createContext, Suspense, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

export const Clicks = createContext(-1);

/** Shows JSX in a few ways: as it is, twice, hidden or not rendered until it's opened, and until it's closed. */
export function Frame({
  children,
  twice,
  panel,
  part,
  closed,
}: Record<"children" | "twice" | "panel" | "part" | "closed", ReactNode>) {
  const [started, setStarted] = useState(false);
  const [clicks, setClicks] = useState(0);
  const [open, setOpen] = useState(false);
  const [parted, setParted] = useState(true);
  useEffect(() => setStarted(true), []);
  return (
    <Clicks.Provider value={clicks}>
      <section id="frame" data-started={started || undefined} onClick={() => setClicks(clicks + 1)}>
        {children}
        <p>after</p>
      </section>
      <div id="twice">
        <div>{twice}</div>
        <Suspense fallback="waiting">
          <div>{twice}</div>
        </Suspense>
      </div>
      <button type="button" id="open" onClick={() => setOpen(true)}>
        open
      </button>
      <div hidden={!open}>{panel}</div>
      <div id="closed">{open && closed}</div>
      <button type="button" id="part" onClick={() => setParted(!parted)}>
        part
      </button>
      <div id="parts">{parted && part}</div>
    </Clicks.Provider>
  );
}

/** What a part of the frame knows of it. */
export const useClicks = () => useContext(Clicks);
