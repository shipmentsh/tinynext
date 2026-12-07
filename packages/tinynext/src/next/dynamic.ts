import { h } from "preact";
import type { ComponentType } from "preact";
import { useState } from "preact/hooks";
import type * as React from "react";

type Loaded<P> = React.ComponentType<P> | { default: React.ComponentType<P> };

export interface DynamicOptions {
  loading?: React.ComponentType;
  /** false renders it in the browser only. */
  ssr?: boolean;
}

const component = <P>(module: Loaded<P>) =>
  ("default" in module ? module.default : module) as ComponentType<P>;

/** A component in its own file, loaded when it's rendered. */
export default function dynamic<P extends object>(
  load: () => Promise<Loaded<P>>,
  { loading, ssr = true }: DynamicOptions = {},
): (props: P) => React.ReactElement | null {
  let found: ComponentType<P> | undefined;
  let loads: Promise<void> | undefined;
  return (props) => {
    if (found) return h(found, props) as React.ReactElement;
    if (ssr)
      throw (loads ??= load().then(
        (module) => {
          found = component(module);
        },
        (error: unknown) => {
          loads = undefined;
          throw error;
        },
      ));
    // Only for client components, as hooks are.
    useState(null);
    return loading ? (h(loading as ComponentType, null) as React.ReactElement) : null;
  };
}
