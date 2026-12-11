import { expect, test } from "vite-plus/test";

import { toRegExp } from "../src/server/middleware.ts";

const matches = (source: string, path: string) => new RegExp(toRegExp(source)).test(path);

test("matchers as Next.js reads them", () => {
  expect(matches("/about", "/about")).toBe(true);
  expect(matches("/about", "/about/")).toBe(true);
  expect(matches("/about", "/about/team")).toBe(false);
  expect(matches("/dashboard/:path*", "/dashboard")).toBe(true);
  expect(matches("/dashboard/:path*", "/dashboard/a/b")).toBe(true);
  expect(matches("/dashboard/:path*", "/dashboards")).toBe(false);
  expect(matches("/blog/:slug", "/blog/hi")).toBe(true);
  expect(matches("/blog/:slug", "/blog/hi/there")).toBe(false);
  expect(matches("/docs/:path+", "/docs")).toBe(false);
  expect(matches("/docs/:path+", "/docs/a/b")).toBe(true);
  expect(matches("/shop/:id?", "/shop")).toBe(true);
  expect(matches("/user/:id(\\d+)", "/user/12")).toBe(true);
  expect(matches("/user/:id(\\d+)", "/user/ada")).toBe(false);
  expect(matches("/file.json", "/fileXjson")).toBe(false);
  const most = "/((?!api|_next/static|_next/image|favicon.ico).*)";
  expect(matches(most, "/")).toBe(true);
  expect(matches(most, "/pricing")).toBe(true);
  expect(matches(most, "/api/users")).toBe(false);
  expect(matches(most, "/favicon.ico")).toBe(false);
});
