import type { MDXComponents } from "mdx/types";

const components: MDXComponents = {
  h1: ({ children }) => <h1 className="big">{children}</h1>,
};

export const useMDXComponents = () => components;
