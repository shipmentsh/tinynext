"use client";

import dynamic from "next/dynamic";

const Menu = dynamic(() => import("./menu").then((m) => m.Menu));

export const Lazy = () => <Menu user="lazy" />;
