"use client";

import { useState } from "react";

export function Breaks() {
  const [broken, setBroken] = useState(false);
  if (broken) throw new Error("broke in the browser");
  return (
    <button id="break" onClick={() => setBroken(true)}>
      Break
    </button>
  );
}
