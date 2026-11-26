"use client";

import { useState } from "react";
import type { ReactNode } from "react";

export function Dialog({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button id="dialog" onClick={() => setOpen(!open)}>
        {title}
      </button>
      {open && <div id="dialog-body">{children}</div>}
    </>
  );
}
