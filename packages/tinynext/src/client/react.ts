// What `react` and `react-dom` are for client components. preact/compat is only there when it's used.
export * from "preact";
export * from "preact/hooks";
export * from "./react19.js";
export { Fragment as StrictMode } from "preact";
export {
  Children,
  PureComponent,
  Suspense,
  default,
  flushSync,
  forwardRef,
  lazy,
  memo,
  use,
  useEffectEvent,
  useInsertionEffect,
} from "preact/compat";
