"use client";

import { useEffect, useState } from "react";

export const start = "visible";

export function Seen() {
  const [started, setStarted] = useState(false);
  useEffect(() => setStarted(true), []);
  return (
    <p id="seen" data-started={started || undefined} style={{ marginTop: "300vh" }}>
      seen
    </p>
  );
}
