"use client";

import { LONG } from "./long";

export const hydrate = "use";

export function Heavy() {
  return (
    <button type="button" id="heavy" data-long={LONG.length}>
      heavy
    </button>
  );
}
