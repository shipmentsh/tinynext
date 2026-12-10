import { createRequire } from "node:module";
import path from "node:path";

import { defineConfig } from "vite-plus";
import type { UserConfig } from "vite-plus";

/** The tsrs that comes with Vite+, which also type checks. */
const vitePlus = createRequire(import.meta.resolve("vite-plus"));
const tsrs = path.join(path.dirname(vitePlus.resolve("tsrs/package.json")), "bin/tsrs");

const ignore = [
  "**/node_modules/**",
  "dist/**",
  "types/**",
  "**/.tinynext/**",
  "**/.wrangler/**",
  "**/.cloudflare/**",
  "test/sites/*/dist/**",
  "**/*.md",
];

const pack = {
  format: "esm",
  dts: { generator: "tsgo", tsgo: { path: tsrs } },
  deps: {
    neverBundle: [/^virtual:/, /^node:/, "cloudflare:workers", "preact", "react"],
  },
} satisfies UserConfig["pack"];

export default defineConfig({
  fmt: { printWidth: 100, sortImports: true, ignorePatterns: ignore },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ignore,
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "typescript/triple-slash-reference": "off",
      "typescript/unbound-method": "off",
      "unicorn/no-thenable": "off",
      "no-empty-pattern": "off",
    },
  },
  test: { include: ["test/*.test.ts"] },
  pack: [
    {
      ...pack,
      entry: { "plugin/index": "src/plugin/index.ts", cli: "src/cli.ts" },
      platform: "node",
      fixedExtension: false,
      // The compilers of "use client" and "use server" are bundled: their package needs React.
      deps: {
        ...pack.deps,
        alwaysBundle: [/^@vitejs\/plugin-rsc/, "magic-string", "estree-walker"],
      },
    },
    {
      ...pack,
      entry: [
        "src/next/*.ts",
        "src/client/{loader,wake,live,call,forms,jsx,ids,react,compat,compat18,preload}.ts",
        "src/client/next/*.ts",
        "src/server/{app,actions,islands,react,compat,files,node,workers}.ts",
      ],
      platform: "neutral",
      unbundle: true,
      clean: false,
    },
  ],
});
