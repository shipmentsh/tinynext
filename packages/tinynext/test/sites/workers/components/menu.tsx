"use client";

import { useId, useState } from "react";
import type { ReactNode } from "react";

export function Menu({ user, children }: { user: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button id={useId()} className="menu" onClick={() => setOpen(!open)}>
        {user} {open ? "open" : "closed"}
      </button>
      {open && <div id="menu-body">{children}</div>}
    </div>
  );
}
