declare module "mdx/types" {
  import type { ComponentType, ReactElement } from "react";

  // What an element or a component of a page is replaced with.
  export type MDXComponents = { [name: string]: ComponentType<any> | string | undefined };
  export interface MDXProps {
    components?: MDXComponents;
    [name: string]: unknown;
  }
  export type MDXContent = (props: MDXProps) => ReactElement;
}
declare module "*.mdx" {
  const Content: import("mdx/types").MDXContent;
  export default Content;
  export const frontmatter: Record<string, any>;
  export const metadata: import("next").Metadata;
}
