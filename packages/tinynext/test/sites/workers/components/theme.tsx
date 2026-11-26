"use client";

import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";

const Context = createContext("light");

export function Theme({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState("light");
  return (
    <Context value={theme}>
      <button id="theme" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
        theme
      </button>
      {children}
    </Context>
  );
}

export function Themed() {
  return <span className="themed">{useContext(Context)}</span>;
}
