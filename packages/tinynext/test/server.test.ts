import { expect, test, vi } from "vite-plus/test";

vi.mock("virtual:tinynext/flags", () => ({ NAVIGATE: true }));

import { escapeHtml, toJson } from "../src/document.ts";
import { revalidatePath } from "../src/next/cache.ts";
import { toHref } from "../src/next/link.ts";
import { metadataFiles } from "../src/server/metadata-files.ts";
import { head } from "../src/server/metadata.ts";
import { Cookies, parseCookies } from "../src/server/request.ts";
import { run } from "../src/server/store.ts";

test("cookies", () => {
  expect([...parseCookies("a=1; b=x%20y;c=%zz; =no; d")]).toEqual([
    ["a", "1"],
    ["b", "x y"],
    ["c", "%zz"],
  ]);
  expect(parseCookies(null).size).toBe(0);
  expect(String(new Cookies("a=1; b=x%20y", () => {}))).toBe("a=1; b=x%20y");
});

test("text can't leave its place in the page", () => {
  expect(escapeHtml(`<a href="x">&'`)).not.toMatch(/[<"]/);
  const value = { a: "</script><!-- --> --!> ---" };
  expect(toJson(value)).not.toMatch(/[<>]|--/);
  expect(JSON.parse(toJson(value))).toEqual(value);
});

test("metadata", async () => {
  const made = await head(
    [
      {
        metadata: {
          metadataBase: new URL("https://x.dev"),
          title: { template: "%s – X", default: "X" },
        },
      },
      {
        generateMetadata: () => ({
          title: 'A "b"',
          alternates: { canonical: "/a" },
          openGraph: { images: "/i.png" },
        }),
      },
    ],
    { params: Promise.resolve({}) },
    { head: "", path: "/" },
  );
  expect(made).toContain("<title>A &quot;b&quot; – X</title>");
  expect(made).toContain('<link rel="canonical" href="https://x.dev/a">');
  expect(made).toContain('<meta property="og:image" content="https://x.dev/i.png">');
  expect(made).toContain('<meta name="twitter:card" content="summary_large_image">');
});

test("addresses in metadata", async () => {
  const at = async (path: string, metadata: object, base = "https://x.dev", links = {}) =>
    head(
      [{ metadata: { metadataBase: new URL(base) } }, { metadata }],
      {},
      { head: "", path, ...links },
    );
  const canonical = async (path: string, value: unknown, base?: string) =>
    /rel="canonical" href="([^"]+)"/.exec(
      await at(path, { alternates: { canonical: value } }, base),
    )?.[1];
  expect(await canonical("/a/b", "./")).toBe("https://x.dev/a/b");
  expect(await canonical("/", "./")).toBe("https://x.dev");
  expect(await canonical("/a", "/c?u=https://y.dev/")).toBe("https://x.dev/c?u=https://y.dev");
  expect(await canonical("/a", "/c", "https://x.dev/docs")).toBe("https://x.dev/docs/c");
  expect(await canonical("/a", "https://y.dev/z")).toBe("https://y.dev/z");
  expect(
    await at("/", { description: null, robots: null, alternates: { canonical: null } }),
  ).not.toContain("null");
  const file = { openGraph: "/a/opengraph-image.png" };
  expect(await at("/a", {}, undefined, file)).toContain("https://x.dev/a/opengraph-image.png");
  const own = await at(
    "/a",
    { openGraph: { images: { url: "/own.png", alt: "Own" } } },
    undefined,
    file,
  );
  expect(own).not.toContain("opengraph-image");
  expect(own).toContain('<meta name="twitter:image:alt" content="Own">');
});

test("metadata builds on what's above", async () => {
  const made = await head(
    [
      { metadata: { title: "Up", openGraph: { siteName: "X" } } },
      {
        generateMetadata: async (_, parent) => ({
          openGraph: { ...((await parent) as { openGraph: object }).openGraph, locale: "fr" },
        }),
      },
    ],
    {},
    { head: "", path: "/" },
  );
  expect(made).toContain('<meta property="og:site_name" content="X">');
  expect(made).toContain('<meta property="og:locale" content="fr">');
});

test("a title's template is for the folders below", async () => {
  const at = (leaf?: number) =>
    head(
      [
        { metadata: { title: { template: "%s – X", default: "X" } } },
        { metadata: { title: "$& $$" } },
      ],
      {},
      { head: "", path: "/", leaf },
    );
  expect(await at()).toContain("<title>$&amp; $$ – X</title>");
  expect(await at(0)).toContain("<title>$&amp; $$</title>");
});

test("sitemap, robots and manifest", () => {
  const write = (name: string, value: unknown) => metadataFiles[name]!.write(value);
  expect(
    write("sitemap.xml", [{ url: "https://x.dev/?a&b", lastModified: "2026-01-01" }]),
  ).toContain("<url><loc>https://x.dev/?a&amp;b</loc><lastmod>2026-01-01</lastmod></url>");
  expect(write("robots.txt", { rules: { userAgent: "*", disallow: ["/a", "/b"] } })).toMatch(
    /User-Agent: \*\nDisallow: \/a\nDisallow: \/b/i,
  );
  expect(JSON.parse(write("manifest.webmanifest", { name: "X" }))).toEqual({ name: "X" });
});

test("revalidatePath only names the page that called the action", () => {
  const from = (page: string, fn: () => void) =>
    run(
      {
        request: new Request("https://site.test/_actions/a/b", {
          headers: { referer: `https://site.test${page}` },
        }),
        url: new URL("https://site.test/_actions/a/b"),
      },
      fn,
    );
  for (const [page, path, type] of [
    ["/contact", "/contact"],
    ["/blog/h%C3%A9", "/blog/hé"],
    ["/blog/hello", "/blog/[slug]", "page"],
    ["/cart", "/(shop)/cart"],
    ["/docs/a/b", "/docs/[...rest]"],
    ["/docs/a/b", "/docs", "layout"],
    ["/anything", "/", "layout"],
  ] as const)
    from(page, () => revalidatePath(path, type));
  for (const [page, path] of [
    ["/contact", "/about"],
    ["/docs/a", "/docs"],
    ["/blog", "/blog/[slug]"],
  ] as const)
    expect(() => from(page, () => revalidatePath(path))).toThrow("names another page");
  expect(() =>
    run({ request: null, url: new URL("https://site.test/") }, () => revalidatePath("/")),
  ).toThrow("only works in a server action");
});

test("each file's metadata starts at once, and gets those above it as its parent", async () => {
  const started: string[] = [];
  let open = () => {};
  const layout = {
    async generateMetadata() {
      started.push("layout");
      await new Promise<void>((done) => (open = done));
      return { title: { template: "%s | Site", default: "Site" } };
    },
  };
  const page = {
    async generateMetadata(_: object, parent: Promise<object>) {
      started.push("page");
      const { title } = (await parent) as { title: { template: string } };
      return { title: `Post in ${title.template}` };
    },
  };
  const made = head([layout, page], {}, { path: "/", leaf: 1, head: "" });
  await new Promise((done) => setTimeout(done));
  expect(started).toEqual(["layout", "page"]);
  open();
  expect(await made).toContain("<title>Post in %s | Site | Site</title>");
});

test("metadata ignores undefined, respects openGraph: null, and keeps protocol-relative URLs", async () => {
  const made = await head(
    [
      {
        metadata: {
          metadataBase: new URL("https://x.dev"),
          description: "Parent",
        },
      },
      {
        metadata: {
          description: undefined,
          openGraph: null,
          alternates: { canonical: "//cdn.x.dev/page" },
        },
        viewport: { width: undefined },
      },
    ],
    {},
    { head: "", path: "/", openGraph: [{ url: "/opengraph-image.png" }] },
  );
  expect(made).toContain('<meta name="description" content="Parent">');
  expect(made).not.toContain("og:image");
  expect(made).toContain('<link rel="canonical" href="//cdn.x.dev/page">');
  expect(made).toContain('content="width=device-width, initial-scale=1"');
});

test("toHref keeps query when search is empty string", () => {
  expect(toHref({ pathname: "/items", search: "", query: { a: "1" } })).toBe("/items?a=1");
});
