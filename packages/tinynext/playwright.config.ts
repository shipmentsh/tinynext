import fs from "node:fs";

import { defineConfig } from "@playwright/test";

/** Each site runs built and in dev, and the same tests pass in both. */
const sites = [
  { name: "static", port: 4710 },
  { name: "workers", port: 4720 },
  { name: "compat", port: 4730 },
];
/** Copies whose files the tests edit. */
const edited = [
  { name: "static", port: 4740 },
  { name: "workers", port: 4750 },
];
const dev = "vp dev --strictPort --port";
const runs = [
  ...sites.flatMap(({ name, port }) => [
    {
      name,
      mode: "build",
      port,
      command: "vp build && vp preview --strictPort --port",
      dir: "sites",
      spec: name,
    },
    { name, mode: "dev", port: port + 1, command: dev, dir: "sites", spec: name },
  ]),
  ...edited.map(({ name, port }) => ({
    name,
    mode: "edits",
    port,
    command: dev,
    dir: "edits",
    spec: "edits",
  })),
];
const chosen = runs.filter(
  ({ name, mode }) => !process.env.ONLY || `${name} ${mode}`.includes(process.env.ONLY),
);

// The config is read by every worker too, which must leave the copies alone.
if (!process.env.TEST_WORKER_INDEX)
  for (const { name, dir } of chosen)
    if (dir === "edits") {
      fs.rmSync(`test/edits/${name}`, { recursive: true, force: true });
      fs.cpSync(`test/sites/${name}`, `test/edits/${name}`, {
        recursive: true,
        verbatimSymlinks: true,
      });
    }

export default defineConfig({
  testDir: "test/e2e",
  outputDir: "test/e2e/results",
  fullyParallel: true,
  reporter: "line",
  projects: chosen.map(({ name, mode, port, spec }) => ({
    name: `${name} ${mode}`,
    testMatch: `${spec}.spec.ts`,
    fullyParallel: mode !== "edits",
    metadata: { dev: mode !== "build", root: `test/edits/${name}` },
    use: { baseURL: `http://localhost:${port}` },
  })),
  webServer: chosen.map(({ name, port, command, dir }) => ({
    command: `${command} ${port}`,
    cwd: `test/${dir}/${name}`,
    url: `http://localhost:${port}/about`,
    reuseExistingServer: false,
    stdout: "ignore" as const,
    env: { PATH: `${import.meta.dirname}/node_modules/.bin:${process.env.PATH}` },
  })),
});
