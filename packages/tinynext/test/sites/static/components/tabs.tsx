"use client";

import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";

export const Open = createContext<[string, (name: string) => void]>(["", () => {}]);

function Root({ children }: { children: ReactNode }) {
  return <Open.Provider value={useState("none")}>{children}</Open.Provider>;
}

function Panel() {
  return <p id="open">{useContext(Open)[0]}</p>;
}

export const Tabs = Object.assign(Root, { Panel });
