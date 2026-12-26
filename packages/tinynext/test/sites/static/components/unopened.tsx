"use client";

import { useClicks } from "./frame";
import { LONG } from "./long";
import { Plain } from "./plain";

export const hydrate = "idle";

export function Unopened() {
  return (
    <div data-long={LONG.length} data-clicks={useClicks()}>
      <Plain id="unopened" />
    </div>
  );
}
