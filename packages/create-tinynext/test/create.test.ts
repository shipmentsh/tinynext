import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vite-plus/test";

import tinynext from "../../tinynext/package.json" with { type: "json" };
import pkg from "../package.json" with { type: "json" };

// Outside this repository, as a site would be, with this package's packages.
const made = fs.mkdtempSync(path.join(os.tmpdir(), "create-tinynext-"));
const packages = path.join(import.meta.dirname, "../node_modules");
const bin = path.join(packages, ".bin");

const run = (command: string, args: string[], cwd: string, agent?: string) => {
  const { status, stdout, stderr } = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    // Vitest's own would build it for development, and the manager that runs the tests isn't the one asked about.
    env: { ...process.env, NODE_ENV: undefined, npm_config_user_agent: agent },
  });
  return { status, output: stdout + stderr };
};

const create = (...args: string[]) =>
  run(process.execPath, [path.join(import.meta.dirname, "../src/index.ts"), ...args], made);

const read = (file: string) => fs.readFileSync(path.join(made, file), "utf8");

afterAll(() => fs.rmSync(made, { recursive: true, force: true }));

describe.each(["static", "workers"])("%s", (site) => {
  const workers = site === "workers";
  const out = workers ? ".cloudflare/output/v1/workers/default/assets" : "dist";

  it("is made", () => {
    const created = create(site, `--${workers ? "" : "no-"}workers`, "--no-install");
    expect(created).toMatchObject({ status: 0 });
    const { name, dependencies, devDependencies, scripts } = JSON.parse(
      read(`${site}/package.json`),
    );
    expect(name).toBe(site);
    expect(dependencies.tinynext).toBe(`^${tinynext.version}`);
    expect("cf" in devDependencies).toBe(workers);
    expect("deploy" in scripts).toBe(workers);
    expect(read(`${site}/.gitignore`)).toContain(".tinynext/");
    expect(read(`${site}/AGENTS.md`).includes("npm run deploy")).toBe(workers);
    if (workers) expect(read("workers/cloudflare.config.ts")).toContain('name: "workers"');
    fs.symlinkSync(packages, path.join(made, site, "node_modules"));
  });

  it("builds", { timeout: 60000 }, () => {
    const built = run(path.join(bin, "vp"), ["build"], path.join(made, site));
    expect(built.status, built.output).toBe(0);
    const page = read(`${site}/${out}/index.html`);
    expect(page).toContain("edit app/page.tsx");
    expect(page).not.toMatch(/<script(?! type="speculationrules")/);
  });

  it("passes its check", { timeout: 60000 }, () => {
    const checked = run(path.join(bin, "vp"), ["check"], path.join(made, site));
    expect(checked.status, checked.output).toBe(0);
  });
});

const starters = path.join(import.meta.dirname, "../../../starters");

it("has the versions tested here", () => {
  expect(pkg.version).toBe(tinynext.version);
  for (const site of ["static", "workers"]) {
    const { dependencies, devDependencies } = JSON.parse(
      fs.readFileSync(path.join(starters, site, "package.json"), "utf8"),
    );
    for (const name of Object.keys({ ...dependencies, ...devDependencies }))
      expect(pkg.devDependencies).toHaveProperty([name]);
  }
});

it("has the same pages in both starters", () => {
  const read = (site: string, file: string) =>
    fs.readFileSync(path.join(starters, site, file), "utf8");
  for (const file of ["app/layout.tsx", "app/page.tsx", "app/globals.css"])
    expect(read("workers", file)).toBe(read("static", file));
  // Workers has no server of its own to start.
  const notes = read("static", "AGENTS.md").replace(/^\| Start .*\n/m, "");
  expect(read("workers", "AGENTS.md").startsWith(notes)).toBe(true);
  expect(fs.readdirSync(path.join(starters, "static/app"))).toHaveLength(3);
});

it("keeps folders with files in them", () => {
  fs.mkdirSync(path.join(made, "full"));
  fs.writeFileSync(path.join(made, "full/notes.txt"), "");
  expect(create("full").output).toContain("already has files");
  expect(fs.readdirSync(path.join(made, "full"))).toEqual(["notes.txt"]);
});

it("turns down names Cloudflare doesn't take", () => {
  expect(create("bad name!").output).toContain("Name it with");
});

it("makes a site in a folder that only has a repository", () => {
  fs.mkdirSync(path.join(made, "My.Repo/.git"), { recursive: true });
  expect(create("My.Repo", "--no-install").status).toBe(0);
  expect(JSON.parse(read("My.Repo/package.json")).name).toBe("my-repo");
});

it("gives commands for the package manager it was run with", () => {
  const index = path.join(import.meta.dirname, "../src/index.ts");
  const created = run(process.execPath, [index, "with-bun", "--no-install"], made, "bun/1.4.5");
  expect(created.output).toContain("bun dev");
  const agents = read("with-bun/AGENTS.md");
  expect(agents).toContain("`bun run build`, then `bun preview`");
  expect(agents).not.toContain("npm");
});

it("says how it's used", () => {
  expect(create("--help").output).toContain("--no-install");
});
