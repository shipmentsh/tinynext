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
/** The Workers site, with what's in test/server instead, on Node. Only the build runs every test. */
const onNode = [
  {
    name: "server",
    mode: "build",
    port: 4760,
    command: "vp build && PORT=4760 node dist/server/index.js #",
  },
  {
    name: "server-preview",
    mode: "build",
    port: 4761,
    command: "vp build && vp preview --strictPort --port",
    grep: /server-rendered pages/,
  },
  {
    name: "server",
    mode: "dev",
    port: 4762,
    command: dev,
    grep: /server-rendered pages|live parts|actions from client/,
  },
];
const runs: {
  name: string;
  mode: string;
  port: number;
  command: string;
  dir: string;
  spec: string;
  grep?: RegExp;
}[] = [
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
  ...onNode.map((run) => ({
    ...run,
    dir: "edits",
    spec: "workers",
  })),
];
const chosen = runs.filter(
  ({ name, mode }) => !process.env.ONLY || `${name} ${mode}`.includes(process.env.ONLY),
);

// The config is read by every worker too, which must leave the copies alone.
if (!process.env.TEST_WORKER_INDEX)
  for (const name of new Set(chosen.filter(({ dir }) => dir === "edits").map(({ name }) => name))) {
    const to = `test/edits/${name}`;
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(`test/sites/${name.startsWith("server") ? "workers" : name}`, to, {
      recursive: true,
      verbatimSymlinks: true,
    });
    if (!name.startsWith("server")) continue;
    fs.cpSync("test/server", to, { recursive: true });
    for (const file of ["cloudflare.config.ts", "env.d.ts", ".cloudflare"])
      fs.rmSync(`${to}/${file}`, { recursive: true, force: true });
  }

export default defineConfig({
  testDir: "test/e2e",
  outputDir: "test/e2e/results",
  fullyParallel: true,
  reporter: "line",
  projects: chosen.map(({ name, mode, port, spec, grep }) => ({
    name: `${name} ${mode}`,
    testMatch: `${spec}.spec.ts`,
    grep,
    // What's fetched when is only in the build.
    grepInvert: mode === "build" ? undefined : /@build/,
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
