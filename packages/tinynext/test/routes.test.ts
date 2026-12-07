import fs from "node:fs";
import path from "node:path";

import { afterAll, expect, test } from "vite-plus/test";

import { withoutRedundant } from "../src/plugin/build.ts";
import { globToRegExp, scanRoutes, toGlobs } from "../src/plugin/routes.ts";
import { clear, write } from "./site.ts";

afterAll(clear);

const scan = (...files: string[]) =>
  scanRoutes(write(Object.fromEntries(["app/layout.tsx", ...files].map((file) => [file, ""]))));

test("pages, groups, private folders and params", () => {
  const { routes, notFound, statics } = scan(
    "app/page.tsx",
    "app/not-found.tsx",
    "app/(group)/about/page.tsx",
    "app/_private/page.tsx",
    "app/%5Fshown/page.tsx",
    "app/blog/[slug]/page.tsx",
    "app/blog/new/page.tsx",
    "app/docs/[...path]/page.tsx",
    "app/[[...rest]]/page.tsx",
    "app/api/route.ts",
    "app/sitemap.ts",
    "app/icon.svg",
  );
  expect(routes.map(({ path, kind }) => `${kind} ${path}`)).toEqual([
    "page /",
    "page /_shown",
    "page /about",
    "route /api",
    "metadata /sitemap.xml",
    "page /blog/new",
    "page /blog/[slug]",
    "page /docs/[...path]",
    "page /[[...rest]]",
  ]);
  expect(notFound?.file).toBe("app/not-found.tsx");
  expect(statics).toEqual([{ file: "app/icon.svg", path: "/icon.svg" }]);
  const match = (path: string) =>
    routes.find(({ pattern }) => new RegExp(pattern).test(path))?.path;
  expect(match("/blog/hello")).toBe("/blog/[slug]");
  expect(match("/blog/new")).toBe("/blog/new");
  expect(match("/docs/a/b")).toBe("/docs/[...path]");
  expect(match("/x/y")).toBe("/[[...rest]]");
});

test("layouts and error files stack up", () => {
  const { routes } = scan(
    "app/error.tsx",
    "app/docs/layout.tsx",
    "app/docs/deep/error.tsx",
    "app/docs/deep/page.tsx",
    "app/docs/page.tsx",
  );
  const [docs, deep] = routes;
  expect(docs).toMatchObject({
    layouts: ["app/layout.tsx", "app/docs/layout.tsx"],
    error: { file: "app/error.tsx", layouts: 1 },
  });
  expect(deep!.error).toEqual({ file: "app/docs/deep/error.tsx", layouts: 2 });
});

test.each([
  ["app/@modal/page.tsx", "parallel and intercepting routes aren't supported"],
  ["app/(.)photo/page.tsx", "parallel and intercepting routes aren't supported"],
  ["app/[[slug]]/page.tsx", "Use [[...slug]]"],
  ["app/a[b/page.tsx", "isn't a route segment"],
])("%s is refused", (file, message) => {
  expect(() => scan(file)).toThrow(message);
});

test("two files can't have one path", () => {
  expect(() => scan("app/page.tsx", "app/route.ts")).toThrow("both a page and a route");
  expect(() => scan("app/[a]/page.tsx", "app/[b]/page.tsx")).toThrow("are the same path");
  expect(() => scan("app/(x)/about/page.tsx", "app/(y)/about/page.tsx")).toThrow("same path");
});

test("a page needs a root layout, and a site an app folder", () => {
  expect(() => scanRoutes(write({ "app/page.tsx": "" }))).toThrow("no root layout");
  expect(() => scanRoutes(write({ "page.tsx": "" }))).toThrow("no app/ folder");
  expect(
    scanRoutes(write({ "src/app/layout.tsx": "", "src/app/page.tsx": "" })).routes,
  ).toHaveLength(1);
});

test("paths as Cloudflare writes them", () => {
  expect(toGlobs("/blog/[slug]")).toEqual(["/blog/*"]);
  // Not /docsify.
  expect(toGlobs("/docs/[[...path]]")).toEqual(["/docs", "/docs/*"]);
  expect(toGlobs("/[[...path]]")).toEqual(["/*"]);
  expect(globToRegExp("/docs/*").test("/docs/a")).toBe(true);
  expect(globToRegExp("/a.b/*").test("/axb/c")).toBe(false);
});

test("rules another one covers", () => {
  expect(withoutRedundant(["/api/*", "/api/a/*", "/api/**", "!/api/b", "/a", "/a"])).toEqual([
    "/api/*",
    "!/api/b",
    "/a",
  ]);
  const files = Array.from({ length: 20000 }, (_, i) => `/docs/${i}`);
  const start = performance.now();
  expect(withoutRedundant(["/assets/*", ...files])).toHaveLength(20001);
  expect(performance.now() - start).toBeLessThan(500);
});

test("files Next.js has and this doesn't are named", () => {
  expect(() => scan("middleware.ts")).toThrow("middleware.ts isn't supported");
  expect(() => scan("next.config.mjs")).toThrow("next.config.mjs isn't supported");
  expect(() => scan("app/docs/not-found.tsx")).toThrow("only app/not-found is supported");
});

test("a linked page isn't left out silently", () => {
  const dir = write({ "app/layout.tsx": "", "shared/deep/page.tsx": "", "data/a.json": "" });
  const link = (from: string, to: string) =>
    fs.symlinkSync(path.join(dir, from), path.join(dir, to));
  link("data", "app/data");
  link("data/a.json", "app/a.json");
  fs.symlinkSync(path.join(dir, "missing-target"), path.join(dir, "app/broken"));
  expect(scanRoutes(dir).routes).toEqual([]);
  link("shared", "app/shared");
  expect(() => scanRoutes(dir)).toThrow("app/shared: symbolic links aren't supported");
  fs.rmSync(path.join(dir, "app/shared"));
  link("shared/deep/page.tsx", "app/page.tsx");
  expect(() => scanRoutes(dir)).toThrow("app/page.tsx: symbolic links aren't supported");
});

test("metadata files that are written already", () => {
  const { statics, routes } = scan(
    "app/robots.txt",
    "app/sitemap.xml",
    "app/manifest.json",
    "app/page.tsx",
  );
  expect(statics.map(({ path }) => path).sort()).toEqual([
    "/manifest.json",
    "/robots.txt",
    "/sitemap.xml",
  ]);
  expect(routes[0]!.links.head).toBe('<link rel="manifest" href="/manifest.json">');
});
