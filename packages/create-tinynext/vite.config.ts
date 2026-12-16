import { defineConfig } from "vite-plus";

import tinynext from "../tinynext/vite.config.ts";

const ignorePatterns = ["**/node_modules/**", "dist/**", "test/made/**", "starters/**", "**/*.md"];

export default defineConfig({
  fmt: { ...tinynext.fmt, ignorePatterns },
  lint: { ...tinynext.lint, ignorePatterns },
  test: { include: ["test/*.test.ts"] },
  run: {
    tasks: {
      test: { command: "vp test", dependsOn: [{ task: "build", from: "devDependencies" }] },
    },
  },
  pack: {
    entry: "src/index.ts",
    format: "esm",
    platform: "node",
    // Bundled, so there's nothing to install before it runs.
    deps: { alwaysBundle: ["@clack/prompts"] },
  },
});
