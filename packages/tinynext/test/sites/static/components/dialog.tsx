"use client";

import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";

const Closing = createContext<(() => void) | null>(null);

export function Dialog({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button id="dialog" onClick={() => setOpen(!open)}>
        {title}
      </button>
      {open && (
        <Closing value={() => setOpen(false)}>
          <div id="dialog-body">{children}</div>
        </Closing>
      )}
    </>
  );
}

export function Close({ children }: { children: ReactNode }) {
  const close = useContext(Closing);
  if (!close) throw new Error("Close is in no dialog.");
  return (
    <button id="close" onClick={close}>
      {children}
    </button>
  );
}
