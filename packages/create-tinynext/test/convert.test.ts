import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterAll, expect, it } from "vite-plus/test";

const made = fs.mkdtempSync(path.join(os.tmpdir(), "convert-tinynext-"));
const packages = path.join(import.meta.dirname, "../node_modules");
const index = path.join(import.meta.dirname, "../src/index.ts");

afterAll(() => fs.rmSync(made, { recursive: true, force: true }));

/** A Next.js site in `made/name` with these files. */
const site = (name: string, files: Record<string, string | object>) => {
  const dir = path.join(made, name);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(
      path.join(dir, file),
      typeof text === "string" ? text : JSON.stringify(text, null, 2),
    );
  }
  return dir;
};

const convert = (dir: string, ...args: string[]) => convertWith(undefined, dir, ...args);

const convertWith = (agent: string | undefined, dir: string, ...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [index, ...args, "--no-install"], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: undefined, npm_config_user_agent: agent },
  });
  return { status, output: stdout + stderr };
};

const read = (dir: string, file: string) => fs.readFileSync(path.join(dir, file), "utf8");
const has = (dir: string, file: string) => fs.existsSync(path.join(dir, file));

const page = `import Image from "next/image";
import Link from "next/link";

export default function Home() {
  return (
    <main>
      <Image src="/logo.svg" alt="Logo" width={100} height={20} priority />
      <Link href="/about">About</Link>
    </main>
  );
}
`;

const layout = `import type { Metadata } from "next";

export const metadata: Metadata = { title: "Site" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`;

const nextApp = {
  "package.json": {
    name: "site",
    scripts: { dev: "next dev", build: "next build", start: "next start", lint: "eslint" },
    dependencies: { next: "16.5.1", react: "19.3.1", "react-dom": "19.3.1", "date-fns": "^4" },
    devDependencies: {
      "@types/react": "^19",
      eslint: "^10",
      "eslint-config-next": "16.5.1",
      typescript: "^5",
    },
  },
  "tsconfig.json": {
    compilerOptions: {
      jsx: "preserve",
      plugins: [{ name: "next" }],
      paths: { "@/*": ["./src/*"] },
    },
    include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  },
  "next-env.d.ts": '/// <reference types="next" />\n',
  "eslint.config.mjs": `import { defineConfig } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([...nextVitals]);
`,
  "AGENTS.md":
    "<!-- BEGIN:nextjs-agent-rules -->\nRead Next.js's docs.\n<!-- END:nextjs-agent-rules -->\n",
  "public/logo.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="20"></svg>',
  "src/app/layout.tsx": layout,
  "src/app/page.tsx": page,
  "src/app/about/page.tsx": "export default function About() {\n  return <h1>About</h1>;\n}\n",
};

it("turns a create-next-app site into one that builds and checks", { timeout: 120000 }, () => {
  const dir = site("plain", {
    ...nextApp,
    "next.config.ts": `import type { NextConfig } from "next";

const nextConfig: NextConfig = { reactStrictMode: true, cacheComponents: true };

export default nextConfig;
`,
  });
  const converted = convert(dir);
  expect(converted.status, converted.output).toBe(0);
  expect(converted.output).toContain("It's ready.");

  const pkg = JSON.parse(read(dir, "package.json"));
  expect(pkg.type).toBe("module");
  expect(pkg.scripts).toMatchObject({ dev: "vp dev", build: "vp build", lint: "vp lint" });
  expect(Object.keys(pkg.dependencies).sort()).toEqual(["date-fns", "preact", "tinynext"]);
  for (const name of ["next", "react", "eslint", "eslint-config-next", "typescript"])
    expect(pkg.devDependencies).not.toHaveProperty([name]);

  const tsconfig = JSON.parse(read(dir, "tsconfig.json"));
  expect(tsconfig.compilerOptions).toMatchObject({
    jsx: "react-jsx",
    types: ["react", "react-dom", "tinynext/types"],
  });
  expect(tsconfig.compilerOptions.plugins).toBeUndefined();
  expect(tsconfig.include).toEqual(["**/*.ts", "**/*.tsx"]);

  for (const file of ["next.config.ts", "next-env.d.ts", "eslint.config.mjs"])
    expect(has(dir, file)).toBe(false);
  expect(read(dir, "vite.config.ts")).toContain("plugins: [tinynext()]");
  expect(read(dir, "AGENTS.md")).not.toContain("Next.js's docs");
  expect(read(dir, "AGENTS.md")).toContain("# A tinynext site");
  expect(read(dir, ".gitignore")).toContain(".tinynext/");

  fs.symlinkSync(packages, path.join(dir, "node_modules"));
  const bin = path.join(packages, ".bin/vp");
  const built = spawnSync(bin, ["build"], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: undefined },
  });
  expect(built.status, built.stdout + built.stderr).toBe(0);
  const html = read(dir, "dist/index.html");
  expect(html).toContain('<link rel="preload" href="/logo.svg" as="image"');
  expect(html).not.toMatch(/<script(?! type="speculationrules")/);
  expect(has(dir, "dist/about.html") || has(dir, "dist/about/index.html")).toBe(true);
  const checked = spawnSync(bin, ["lint"], { cwd: dir, encoding: "utf8" });
  expect(checked.status, checked.stdout + checked.stderr).toBe(0);
});

it("carries over next.config and says what it can't", () => {
  const dir = site("configured", {
    ...nextApp,
    "next.config.mjs": `export default {
  images: { remotePatterns: [new URL("https://cdn.example.com/**")], domains: ["img.example.com"], minimumCacheTTL: 60 },
  env: { API: "x" },
  webpack: (config) => config,
  async redirects() {
    return [
      { source: "/old", destination: "/new", permanent: true },
      { source: "/blog/:slug*", destination: "/posts/:slug*", permanent: false },
      { source: "/only-mobile", has: [{ type: "header", key: "x" }], destination: "/", permanent: false },
    ];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: "https://api.example.com/:path*" }];
  },
  async headers() {
    return [{ source: "/(.*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] }, { source: "/fonts/:file*", headers: [{ key: "Cache-Control", value: "max-age=31536000" }] }];
  },
};
`,
    "middleware.ts": "export function middleware() {}\n",
    "src/app/actions.ts": '"use server";\n\nexport async function save() {}\n',
  });
  const converted = convert(dir, "--workers");
  expect(converted.status, converted.output).toBe(0);
  for (const said of [
    "images.minimumCacheTTL",
    "webpack isn't carried over",
    "env (API)",
    "/only-mobile has more than",
    "/api/:path* goes to another site",
    "middleware.ts",
  ])
    expect(converted.output).toContain(said);
  expect(converted.output).toContain("It needs a server: src/app/actions.ts has server actions.");

  expect(read(dir, "public/_redirects")).toBe("/old /new 308\n/blog/* /posts/:splat 307\n");
  expect(read(dir, "public/_headers")).toBe(
    "/*\n  X-Frame-Options: DENY\n/fonts/*\n  Cache-Control: max-age=31536000\n",
  );
  const config = read(dir, "vite.config.ts");
  expect(config).toContain("workers: true");
  expect(config).toContain('hostname: "cdn.example.com"');
  expect(config).toContain('hostname: "img.example.com"');
  expect(config).not.toContain("minimumCacheTTL");
  expect(read(dir, "cloudflare.config.ts")).toContain('name: "site"');
  expect(JSON.parse(read(dir, "package.json")).scripts.deploy).toBe("cf deploy");
});

it("runs a site that needs a server on Node.js when it isn't for Workers", () => {
  const dir = site("server", {
    ...nextApp,
    "src/app/api/form/route.ts": "export async function POST() {\n  return new Response();\n}\n",
  });
  expect(convert(dir, "--no-workers").status).toBe(0);
  expect(read(dir, "vite.config.ts")).toContain("server: true");
  expect(JSON.parse(read(dir, "package.json")).scripts.start).toBe("tinynext start");
  expect(JSON.parse(read(dir, "package.json")).scripts.start).toBe("tinynext start");
});

it("swaps Tailwind's PostCSS plugin for its Vite one", () => {
  const dir = site("tailwind", {
    ...nextApp,
    "package.json": {
      ...nextApp["package.json"],
      devDependencies: { tailwindcss: "^4.3.0", "@tailwindcss/postcss": "^4.3.0" },
    },
    "postcss.config.mjs": 'export default { plugins: { "@tailwindcss/postcss": {} } };\n',
  });
  expect(convert(dir).status).toBe(0);
  const { devDependencies } = JSON.parse(read(dir, "package.json"));
  expect(devDependencies["@tailwindcss/vite"]).toBe("^4.3.0");
  expect(devDependencies).not.toHaveProperty(["@tailwindcss/postcss"]);
  expect(has(dir, "postcss.config.mjs")).toBe(false);
  expect(read(dir, "vite.config.ts")).toContain("plugins: [tinynext(), tailwindcss()]");
});

it("keeps a config it can't run, and ESLint rules of the site's own", () => {
  const dir = site("kept", {
    ...nextApp,
    "next.config.mjs": 'import missing from "./missing.mjs";\nexport default missing;\n',
    "eslint.config.mjs": `import nextVitals from "eslint-config-next/core-web-vitals";
import unicorn from "eslint-plugin-unicorn";

export default [...nextVitals, unicorn.configs.recommended];
`,
  });
  const converted = convert(dir);
  expect(converted.status).toBe(0);
  expect(converted.output).toContain("next.config.mjs couldn't be read");
  expect(converted.output).toContain("eslint.config.mjs uses eslint-config-next");
  expect(has(dir, "next.config.mjs")).toBe(true);
  expect(has(dir, "eslint.config.mjs")).toBe(true);
});

it("leaves a site with uncommitted changes alone", () => {
  const dir = site("changed", nextApp);
  spawnSync("git", ["init", "-q"], { cwd: dir });
  const converted = convert(dir);
  expect(converted.status).toBe(1);
  expect(converted.output).toContain("Commit its changes first");
  expect(JSON.parse(read(dir, "package.json")).dependencies.next).toBe("16.5.1");
});

it("converts a site named on the command line", () => {
  site("named", nextApp);
  const { status } = convert(made, "named");
  expect(status).toBe(0);
  expect(has(path.join(made, "named"), "vite.config.ts")).toBe(true);
});

it("keeps Tailwind 3 on PostCSS, and a site with CommonJS left stays CommonJS", () => {
  const dir = site("tailwind3", {
    ...nextApp,
    "package.json": { ...nextApp["package.json"], devDependencies: { tailwindcss: "^3.4.0" } },
    "postcss.config.js": "module.exports = { plugins: { tailwindcss: {}, autoprefixer: {} } };\n",
  });
  expect(convert(dir).status).toBe(0);
  const pkg = JSON.parse(read(dir, "package.json"));
  expect(pkg.devDependencies).not.toHaveProperty(["@tailwindcss/vite"]);
  expect(pkg.type).toBeUndefined();
  expect(has(dir, "postcss.config.js")).toBe(true);
  expect(read(dir, "vite.config.ts")).not.toContain("tailwindcss");
});

it("is a module once the CommonJS configs it deletes are gone", () => {
  const dir = site("commonjs", {
    ...nextApp,
    "package.json": {
      ...nextApp["package.json"],
      devDependencies: { tailwindcss: "^4.3.0", "@tailwindcss/postcss": "^4.3.0" },
    },
    "next.config.js":
      'console.log("loading");\nmodule.exports = { images: { unoptimized: true } };\n',
    "postcss.config.js": 'module.exports = { plugins: { "@tailwindcss/postcss": {} } };\n',
  });
  const converted = convert(dir);
  expect(converted.status, converted.output).toBe(0);
  expect(converted.output).not.toContain("couldn't be read");
  expect(read(dir, "vite.config.ts")).toContain("unoptimized: true");
  expect(JSON.parse(read(dir, "package.json")).type).toBe("module");
});

it("adds what pnpm needs for Workers, beside the site's own settings", () => {
  const dir = site("pnpm", { ...nextApp, "pnpm-lock.yaml": "" });
  const converted = convertWith("pnpm/10.0.0", dir, "--workers");
  expect(converted.status, converted.output).toBe(0);
  expect(read(dir, "pnpm-workspace.yaml")).toContain("workerd: true");
  expect(converted.output).toContain("pnpm dev");

  const own = site("pnpm-own", {
    ...nextApp,
    "pnpm-lock.yaml": "",
    "pnpm-workspace.yaml": "packages: []\n",
  });
  const kept = convertWith("npm/11.0.0", own, "--workers");
  expect(kept.output).toContain("Add this to pnpm-workspace.yaml");
  expect(read(own, "pnpm-workspace.yaml")).toBe("packages: []\n");
});

it("turns down a Pages Router site", () => {
  const files = Object.entries(nextApp).filter(([file]) => !file.startsWith("src/app/"));
  const dir = site("pages", { ...Object.fromEntries(files), "pages/index.tsx": page });
  const converted = convert(dir);
  expect(converted.status).toBe(1);
  expect(converted.output).toContain("App Router only");
  expect(JSON.parse(read(dir, "package.json")).dependencies.next).toBe("16.5.1");
});

it("only minds uncommitted changes in the site's own folder", () => {
  const repo = path.join(made, "repo");
  const dir = site("repo/apps/web", nextApp);
  spawnSync("git", ["init", "-q"], { cwd: repo });
  // Git sees the site as unchanged, and a file beside it as changed.
  fs.writeFileSync(path.join(repo, ".git/info/exclude"), "apps/\n");
  fs.writeFileSync(path.join(repo, "notes.txt"), "");
  expect(convert(dir).status).toBe(0);
});
