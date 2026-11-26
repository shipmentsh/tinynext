import { h } from "preact";
import type { ComponentType } from "preact";

export { Fragment } from "preact";

/** Preact's JSX runtime is a second `h`. This one calls the first. */
export const jsx = (type: ComponentType, props: object, key?: string) =>
  h(type, key === undefined ? props : { ...props, key });

export const jsxs = jsx;
