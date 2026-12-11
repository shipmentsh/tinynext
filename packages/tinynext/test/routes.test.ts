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

test("two files can't have one path", () => {
  expect(() => scan("app/page.tsx", "app/route.ts")).toThrow("both a page and a route");
  expect(() => scan("app/[a]/page.tsx", "app/[b]/page.tsx")).toThrow("are the same path");
  expect(() => scan("app/(x)/about/page.tsx", "app/(y)/about/page.tsx")).toThrow("same path");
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
});

test("files Next.js has and this doesn't are named", () => {
  expect(() => scan("app/(.)photo/page.tsx")).toThrow("intercepting routes aren't supported");
  expect(() => scan("app/@modal/page.tsx")).toThrow(
    "app/@modal/page.tsx: there's no page at its path, so app/default.tsx is needed.",
  );
  expect(() => scan("app/global-error.tsx")).toThrow("app/global-error.tsx isn't supported");
  expect(() => scan("instrumentation.ts")).toThrow("instrumentation.ts isn't supported");
  expect(() => scan("middleware.ts", "proxy.ts")).toThrow("do the same");
  expect(() => scan("next.config.mjs")).toThrow("next.config.mjs isn't supported");
  expect(() => scan("app/docs/not-found.tsx")).toThrow("only app/not-found is supported");
});
