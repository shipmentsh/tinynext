import { transformWithOxc } from "vite";
import type { Plugin, ResolvedConfig } from "vite";

/** Where a .js file may have JSX. */
export const JSX = /<\/|\/>/;

/** JSX in .js files, which Vite reads in .jsx and .tsx ones. */
export function jsx(): Plugin {
  let config: ResolvedConfig;
  return {
    name: "tinynext:jsx",
    enforce: "pre",
    sharedDuringBuild: true,
    configResolved(resolved) {
      config = resolved;
    },
    transform: {
      filter: { id: { include: /^[^\0]+\.js$/, exclude: "**/node_modules/**" }, code: JSX },
      handler(code, id) {
        const options = { jsx: (config.oxc || {}).jsx, lang: "jsx" as const };
        return transformWithOxc(code, id, options, undefined, config);
      },
    },
  };
}
