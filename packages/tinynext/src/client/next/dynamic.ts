import { h } from "preact";
import type { ComponentType } from "preact";
import lazy, { ErrorBoundary } from "preact-iso/lazy";
import { useEffect, useState } from "preact/hooks";

import type dynamicOnServer from "../../next/dynamic.js";
import type { DynamicOptions } from "../../next/dynamic.js";

type Load<P> = Parameters<typeof dynamicOnServer<P & object>>[0];

const component = (module: object) =>
  ("default" in module ? module.default : module) as ComponentType;

export default function dynamic<P extends object>(
  load: Load<P>,
  { loading, ssr = true }: DynamicOptions = {},
) {
  if (ssr) {
    const Lazy = lazy(() =>
      load().then(component, (error: unknown) => () => {
        throw error;
      }),
    );
    return (props: P) => h(ErrorBoundary, null, h(Lazy, props));
  }
  return (props: P) => {
    const [Loaded, setLoaded] = useState<ComponentType | null>(null);
    useEffect(() => {
      // A failed load throws where it renders, for an error boundary to catch.
      void load().then(
        (module) => setLoaded(() => component(module)),
        (error: unknown) =>
          setLoaded(() => () => {
            throw error;
          }),
      );
    }, []);
    return Loaded ? h(Loaded, props) : loading && h(loading as ComponentType, null);
  };
}
