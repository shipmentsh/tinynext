import MagicString from "magic-string";
import type { Plugin } from "vite";

import { walkValues } from "./ast.js";
import type { Site } from "./site.js";

const FILE = /^\.{1,2}\/.+\.(ttf|otf|woff2?|png|jpe?g|webp|avif|gif|svg)$/;

/** Puts files that server code finds by `import.meta.url` in it, such as a social card's font. */
export function inline(site: Site): Plugin {
  return {
    name: "tinynext:inline",
    sharedDuringBuild: true,
    applyToEnvironment: ({ name }) => site.isServer(name),
    transform: {
      filter: { id: { exclude: "**/node_modules/**" }, code: /\bimport\.meta\.url\b/ },
      handler(code, id) {
        if (site.isRuntime(id)) return;
        const out = new MagicString(code);
        let count = 0;
        walkValues(this.parse(code), ({ type, start, end, callee, arguments: args }) => {
          if (type !== "NewExpression" || callee.name !== "URL" || args.length !== 2) return;
          const [{ value: file }, base] = args;
          if (!FILE.test(file) || code.slice(base.start, base.end) !== "import.meta.url") return;
          const name = `$$file${count++}`;
          out.append(`\nimport ${name} from ${JSON.stringify(`${file}?inline`)};`);
          out.update(start, end, `new URL(${name})`);
        });
        if (!count) return;
        return { code: out.toString(), map: out.generateMap({ hires: true }) };
      },
    },
  };
}
