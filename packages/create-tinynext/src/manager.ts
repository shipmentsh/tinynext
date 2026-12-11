import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** The package manager this was run with, from what it tells the scripts it runs. */
export let manager =
  /^(npm|pnpm|yarn|bun)\//.exec(process.env.npm_config_user_agent ?? "")?.[1] ?? "npm";

const LOCKFILES = {
  "bun.lock": "bun",
  "bun.lockb": "bun",
  "pnpm-lock.yaml": "pnpm",
  "yarn.lock": "yarn",
  "package-lock.json": "npm",
};

/** A site that's there already keeps the package manager its lockfile is for. */
export const useManagerOf = (dir: string) => {
  const lockfile = Object.keys(LOCKFILES).find((name) => fs.existsSync(path.join(dir, name)));
  if (lockfile) manager = LOCKFILES[lockfile as keyof typeof LOCKFILES];
};

/** The shortest way to run a script: npm needs `run`, and bun has its own build and test. */
export const script = (name: string) =>
  manager === "npm" || (manager === "bun" && ["build", "test"].includes(name))
    ? `${manager} run ${name}`
    : `${manager} ${name}`;

/** Runs the install in `dir`, and says whether it worked. */
export const runInstall = (dir: string) =>
  spawnSync(manager, ["install"], {
    cwd: dir,
    stdio: "inherit",
    // Windows finds npm only through a shell.
    shell: process.platform === "win32",
  }).status === 0;

/** The first commands to type: into the folder, unless it's this one, and the install if it was left out. */
export const firstSteps = (dir: string, installed: boolean) => {
  const near = path.relative(process.cwd(), dir);
  const to = near.length <= dir.length ? near : dir;
  return [
    to && `cd ${/[\s"'$&()]/.test(to) ? `"${to}"` : to}`,
    installed ? "" : `${manager} install`,
  ].filter(Boolean);
};

/** The settings files some package managers need before the site installs and builds. */
export const managerFiles = (workers: boolean): Record<string, string> => ({
  // pnpm's install fails until it knows about each package with an install script.
  ...(manager === "pnpm" &&
    workers && { "pnpm-workspace.yaml": "allowBuilds:\n  workerd: true\n" }),
  // Vite+ and tinynext need a node_modules folder, which Yarn otherwise doesn't make.
  ...(manager === "yarn" && { ".yarnrc.yml": "nodeLinker: node-modules\n" }),
});
