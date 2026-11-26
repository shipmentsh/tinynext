import type { ComponentChildren } from "preact";

/** The server's HTML has the names. The browser animates pages by itself. */
export const ViewTransition = ({ children }: { children?: ComponentChildren }) => children;

export const addTransitionType = () => {};
