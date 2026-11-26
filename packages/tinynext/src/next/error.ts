import { Component, h } from "preact";
import type { ComponentType, PropsWithChildren, ReactNode } from "react";

export interface ErrorInfo {
  error: unknown;
  /** Loads the page again. */
  retry: () => void;
  /** Renders the children again. */
  reset: () => void;
}

interface State {
  failed?: { error: unknown } | undefined;
}

/** A component that shows something else when what's inside it fails in the browser. */
export function catchError<P extends object>(
  fallback: (props: P, info: ErrorInfo) => ReactNode,
): ComponentType<PropsWithChildren<P>> {
  const Shown = ({ props, info }: { props: P; info: ErrorInfo }) => fallback(props, info);
  class Boundary extends Component<PropsWithChildren<P>, State> {
    static override getDerivedStateFromError(error: unknown): State {
      return { failed: { error } };
    }

    override render() {
      const { children, ...props } = this.props;
      const { failed } = this.state;
      if (!failed) return children;
      const info = {
        error: failed.error,
        retry: () => location.reload(),
        reset: () => this.setState({ failed: undefined }),
      };
      return h(Shown as never, { props, info });
    }
  }
  return Boundary as never;
}
