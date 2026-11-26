import type { Plugin } from "vite";
import type { VitePluginSatteriOptions } from "vite-plugin-satteri";

import type { Site } from "./site.js";
import { ids } from "./virtual.js";

export type MdxOptions = Pick<
  VitePluginSatteriOptions,
  "features" | "mdastPlugins" | "hastPlugins"
>;

/** Compiles MDX with Sätteri, which is only loaded for a site that has some. */
export function mdx(site: Site): Plugin {
  type Compile = (code: string, id: string) => Promise<{ code: string; map: null } | null>;
  let compiler: Promise<Compile> | undefined;

  async function load() {
    const { satteri } = await import("vite-plugin-satteri");
    const { transform } = satteri({
      ...site.options.mdx,
      markdown: false,
      mdx: { jsxImportSource: "preact", providerImportSource: ids.mdx, development: site.dev },
    });
    return transform as Compile;
  }

  return {
    name: "tinynext:mdx",
    enforce: "pre",
    sharedDuringBuild: true,
    transform: {
      filter: { id: { include: /\.mdx(\?|$)/, exclude: /[?&](raw|url)\b/ } },
      handler: async (code, id) => (await (compiler ??= load()))(code, id),
    },
  };
}
