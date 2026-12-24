import fs from "node:fs";
import path from "node:path";

import sharp from "sharp";
import { afterAll, afterEach, expect, test, vi } from "vite-plus/test";

import { build, clear, page } from "./site.ts";

afterAll(clear);
afterEach(() => void vi.restoreAllMocks());

type Images = NonNullable<NonNullable<Parameters<typeof build>[1]>["images"]>;

const component = (name: string) =>
  fs.readFileSync(path.join(import.meta.dirname, "sites/static/components", name));
const photo = component("photo.jpg");
const woff2 = component("pacifico.woff2");

/** Answers requests by their URL. */
const answer = (to: (url: string) => string | Uint8Array | null) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const body = to(new Request(url).url);
    return new Response(body as BodyInit | null, { status: body ? 200 : 404 });
  });

const face = (subset: string, style: string, weight: string) => `/* ${subset} */
@font-face {
  font-family: 'Open Sans';
  font-style: ${style};
  font-weight: ${weight};
  src: url(https://fonts.gstatic.com/${subset}-${style}-${weight}-${Math.random()}.woff2) format('woff2');
}
`;

test("Google fonts", async () => {
  const asked: string[] = [];
  answer((url) => {
    if (!url.startsWith("https://fonts.googleapis.com")) return woff2;
    asked.push(decodeURIComponent(url.slice(url.indexOf("family="))));
    return face("latin", "normal", "400") + face("greek", "italic", "400");
  });
  const site = await build({
    "app/layout.tsx": `import { Open_Sans, Roboto_Flex, Lobster as Curly } from "next/font/google";
import { Other } from "../other";
export const sans = Open_Sans({ subsets: ["latin"], variable: "--sans", style: ["italic", "normal"], display: "optional" });
const flex = Roboto_Flex({ subsets: ["latin"], axes: ["slnt", "GRAD"], fallback: ["system-ui"], adjustFontFallback: false });
const curly = Curly({ preload: false, weight: "400" });
export default ({ children }) => <html className={sans.variable}><body className={flex.className} style={curly.style}>{children}<Other /></body></html>;`,
    "other.tsx": `"use client";
import { useState } from "react";
import { Open_Sans } from "next/font/google";
const bold = Open_Sans({ subsets: ["latin", "greek"], weight: ["700", "400"] });
export const Other = () => <p className={bold.className} onClick={useState()[1]}>{JSON.stringify(bold.style)}</p>;`,
    "app/page.tsx": page("<p />"),
  });
  expect(asked.sort()).toEqual([
    "family=Lobster&display=swap",
    "family=Open+Sans:ital,wght@0,300..800;1,300..800&display=optional",
    "family=Open+Sans:wght@400;700&display=swap",
    "family=Roboto+Flex:slnt,wght,GRAD@-10..0,100..1000,-200..150&display=swap",
  ]);
  const html = site.read("index.html");
  const preloads = html.match(
    /<link rel="preload"[^>]*as="font" type="font\/woff2" crossorigin>/g,
  )!;
  // The files are the same here, so there's one.
  expect(preloads).toHaveLength(1);
  expect(site.has(/href="\/([^"]+)"/.exec(preloads[0]!)![1]!)).toBe(true);
  const font = /href="([^"]+)"/.exec(preloads[0]!)![1]!;
  expect(site.read("_headers")).toContain(
    `/\n  Link: <${font}>; rel=preload; as=font; crossorigin\n`,
  );
  const css = /<style>(.*?)<\/style>/s.exec(html)![1]!;
  expect(css).toContain("--sans:");
  expect(css).toMatch(/font-family:\s*Open Sans Fallback;src:local\(Arial\);ascent-override/);
  expect(css).toMatch(/Roboto Flex,\s*system-ui/);
  expect(html).toMatch(/style="font-family:'Lobster'.*?;font-weight:400;font-style:normal;"/);
  // It's the same font in the browser.
  const name = /<p class="(__className_\w+)"/.exec(html)![1]!;
  const scripts = site.scripts().map((file) => site.read(`assets/${file}`));
  expect(scripts.join()).toContain(name);
});

test.each([
  ["Open_Sans({})", "Open Sans: it needs subsets to preload, or preload: false."],
  ["Open_Sans({ subsets: [name] })", "Open Sans: the options of a font have to be written out"],
])("a font that's %s", async (call, message) => {
  answer((url) => (url.includes("googleapis") ? face("latin", "normal", "400") : woff2));
  const files = {
    "app/page.tsx": page(
      "<p />",
      `import { Open_Sans } from "next/font/google";
const name = String(1);
export const font = ${call};`,
    ),
  };
  await expect(build(files)).rejects.toThrow(message);
});

test("a font with split has everyday characters in a file of their own", async () => {
  const asked: string[] = [];
  answer((url) => {
    if (!url.includes("googleapis"))
      return new Uint8Array([...woff2, url.includes("latin") ? 0 : 1]);
    const text = new URL(url).searchParams.get("text");
    if (text === null) return face("latin", "normal", "400") + face("latin-ext", "normal", "400");
    asked.push(text);
    return face("small", "normal", "400")
      .replace(/^.*\n/, "")
      .replace("}", "unicode-range: U+20-7E; }");
  });
  const site = await build({
    "app/page.tsx": page(
      "<p className={font.className}>Señor</p>",
      `import { Open_Sans } from "next/font/google";
const font = Open_Sans({ subsets: ["latin"], split: true });`,
    ),
  });
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("abc");
  expect(asked[0]).toContain("ñ");
  expect(asked[0]).not.toContain("é");
  const html = site.read("index.html");
  // Only the small one is fetched first, and its rule is the last, which browsers take.
  expect(html.match(/<link[^>]*as="font"[^>]*>/g)).toHaveLength(1);
  expect(html).toMatch(/<link[^>]*open-sans-first-[^>]*>/);
  const css = site
    .files()
    .filter((name) => name.endsWith(".css"))
    .reduce((all, name) => all + site.read(name), html);
  expect(css.lastIndexOf("open-sans-first-")).toBeGreaterThan(css.lastIndexOf("open-sans-latin-"));
  await expect(
    build({
      "app/a.woff2": woff2,
      "app/page.tsx": page(
        "<p />",
        `import local from "next/font/local";
export const font = local({ src: "./a.woff2", split: true });`,
      ),
    }),
  ).rejects.toThrow("only Google's fonts can have split.");
});

test("fonts of the site's own", async () => {
  const site = await build({
    "app/fonts/a.woff2": woff2,
    "app/fonts/b.woff2": new Uint8Array([...woff2, 0]),
    "app/fonts.ts": `import local from "next/font/local";
export const mine = local({
  src: [{ path: "./fonts/a.woff2", weight: "400" }, { path: "./fonts/b.woff2", weight: "bold", style: "italic" }],
  variable: "--mine",
  adjustFontFallback: "Times New Roman",
  declarations: [{ prop: "ascent-override", value: "90%" }],
});`,
    "app/page.tsx": page(
      "<p className={mine.variable} style={mine.style} />",
      'import { mine } from "./fonts";',
    ),
    "app/other/page.tsx": page("<p />"),
  });
  const html = site.read("index.html");
  expect(html.match(/as="font"/g)).toHaveLength(2);
  expect(site.read("other.html")).not.toContain('as="font"');
  expect(html).toMatch(
    /src:url\(\/assets\/b-.{8}\.woff2\)format\("woff2"\);font-display:swap;font-weight:700;font-style:italic\}/,
  );
  expect(html).toContain("local(Times New Roman)");
  expect(html).not.toContain("font-weight:400;font-style");
  await expect(
    build({
      "app/page.tsx": page(
        "<p />",
        `import local from "next/font/local";
export const font = local({ src: "./gone.woff2" });`,
      ),
    }),
  ).rejects.toThrow("localFont: ./gone.woff2 doesn't exist.");
});

test('a font with load: "idle" is fetched after the page', async () => {
  const site = await build({
    "app/fonts/a.woff2": woff2,
    "fonts.ts": `import local from "next/font/local";
export const late = local({ src: "./app/fonts/a.woff2", variable: "--late", load: "idle" });`,
    "app/page.tsx": page("<p className={late.variable} />", 'import { late } from "../fonts";'),
    "app/other/page.tsx": page("<p />"),
  });
  const html = site.read("index.html");
  expect(html).not.toContain('as="font"');
  const [css] = /<style>.*?<\/style>/s.exec(html)!;
  expect(css).toMatch(/--late:"late_\w+", "late_\w+ Fallback"/);
  // Only its fallback's, so that its text is in that.
  expect(css.match(/@font-face/g)).toHaveLength(1);
  const [, sheet] = /<link rel="stylesheet" href="\/([^"]+)" media="not all"><script>/.exec(html)!;
  const [, file] = /src:url\(\/(assets\/a-\w+\.woff2)\) format/.exec(site.read(sheet!))!;
  expect([...site.bytes(file!)]).toEqual([...woff2]);
  expect(site.read("other.html")).not.toContain("not all");
});

test("fonts of a package", async () => {
  const site = await build({
    "node_modules/type/package.json": JSON.stringify({
      name: "type",
      type: "module",
      exports: { "./sans": "./dist/sans.js" },
      peerDependencies: { next: "*" },
    }),
    "node_modules/type/dist/fonts/a.woff2": woff2,
    "node_modules/type/dist/sans.js": `import localFont from "next/font/local";
export const Sans = localFont({ src: "./fonts/a.woff2", variable: "--sans", weight: "100 900" });
`,
    "app/page.tsx": page("<p className={Sans.variable} />", 'import { Sans } from "type/sans";'),
  });
  const html = site.read("index.html");
  expect(html.match(/as="font"/g)).toHaveLength(1);
  expect(html).toContain("font-weight:100 900");
  expect(html).toMatch(/<p class="__variable_/);
});

test("images of other sites", async () => {
  const fetched = answer((url) => (url.includes("/gone") ? null : photo));
  const site = await build(
    {
      "app/page.tsx": page(
        `<main>
  <Image src="https://a.example.com/x/photo one.jpg?v=1&w=2" alt="" width={300} height={200} />
  <Image src="https://a.example.com/x/gone.jpg?a=1&b=2" alt="" width={300} height={200} />
  <Image src="https://any.example.org/photo.jpg" alt="" width={300} height={200} quality={90} unoptimized />
  <Image src="https://any.example.org/photo.jpg" alt="" width={300} height={200} loader={({ src, width }) => src + "?" + width} />
  <Image src="https://a.example.com/x/wide.jpg" alt="" fill />
</main>`,
        'import Image from "next/image";',
      ),
    },
    {
      images: {
        remotePatterns: [{ protocol: "https", hostname: "*.example.com", pathname: "/x/**" }],
        formats: ["image/avif"],
        deviceSizes: [640, 1000],
        imageSizes: [384],
      },
    },
  );
  const html = site.read("index.html");
  expect(html).toMatch(
    /srcset="\/assets\/photo_one-\w+\.384\.avif 1x, \/assets\/photo_one-\w+\.640\.avif 2x"/,
  );
  expect(html).toContain('src="https://a.example.com/x/gone.jpg?a=1&amp;b=2"');
  expect(html).toContain('src="https://any.example.org/photo.jpg"');
  expect(html).toContain('src="https://any.example.org/photo.jpg?640"');
  // As wide as it is, and no wider.
  expect(html).toMatch(/wide-\w+\.1000\.avif 1000w" src="\/assets\/wide-\w+\.1000\.avif"/);
  expect(html).not.toContain("_next/image");
  const file = site.files().find((name) => /photo_one-\w+\.640/.test(name))!;
  const { format, width } = await sharp(site.bytes(file)).metadata();
  expect([format, width]).toEqual(["heif", 640]);
  expect(
    fetched.mock.calls.filter(([url]) => new Request(url).url.includes("one.jpg?v")),
  ).toHaveLength(1);
});

test.concurrent.each([
  ["*.example.com", "https://localhost/x.example.com/a.jpg"],
  ["**.example.com", "https://evil.test/x.example.com/a.jpg"],
  ["**.example.com", "https://evil.test/?.example.com/"],
  ["a.example.com", "https://a.example.com/a.jpg?v=1"],
])("a site like %s that isn't it: %s", async (hostname, src) => {
  const made = build(
    {
      "app/page.tsx": page(
        `<Image src="${src}" alt="" width={300} height={200} />`,
        'import Image from "next/image";',
      ),
    },
    { images: { remotePatterns: [{ protocol: "https", hostname, search: "" }] } },
  );
  await expect(made).rejects.toThrow("remotePatterns");
});

test("images of the site's own", async () => {
  const site = await build({
    "app/photo.jpg": photo,
    "app/icon.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"/>',
    "public/a b.jpg": photo,
    "client.tsx": `"use client";
import { useState } from "react";
export const Client = ({ img }) => <img onClick={useState()[1]} {...img} />;`,
    "app/page.tsx": page(
      `<main>
  <Image src={photo} alt="" placeholder="blur" height={75} quality={90} preload id="photo" />
  <Image src="/a b.jpg" alt="" width="100" height="75" sizes="(max-width: 600px) 100vw, 10vw" />
  <Image src={icon} alt="" />
  <Image src="/gone.jpg" alt="" width={10} height={10} />
  <Client img={getImageProps({ src: "/a b.jpg", alt: "", width: 32, height: 24 }).props} />
</main>`,
      `import Image, { getImageProps } from "next/image";
import photo from "./photo.jpg";
import icon from "./icon.svg";
import { Client } from "../client";`,
    ),
  });
  const html = site.read("index.html");
  expect(html).toMatch(
    /<link rel="preload" as="image" imagesrcset="\/assets\/photo-.{8}\.128\.webp 1x/i,
  );
  expect(html).toMatch(/<img decoding="async" alt id="photo" width="100" height="75"/);
  expect(html).toMatch(/background-image:url\(&quot;data:image\/webp;base64/);
  expect(html).toContain(`ONLOAD="this.style.backgroundImage=''"`);
  expect(html).toMatch(
    /sizes="\(max-width: 600px\) 100vw, 10vw" srcset="\/assets\/a_b-\w+\.64\.webp 64w/,
  );
  expect(html).toMatch(/\.828\.webp 828w, \/assets\/a_b-\w+\.1000\.webp 1000w"/);
  expect(html).toMatch(/width="20" height="10" src="\/assets\/icon-.{8}\.svg"/);
  expect(html).toContain('src="/gone.jpg"');
  expect(html).toMatch(/"srcSet":"\/assets\/a_b-\w+\.32\.webp 1x, \/assets\/a_b-\w+\.64\.webp 2x"/);
  // Only what pages ask for.
  expect(site.files().filter((name) => /assets\/photo-/.test(name))).toHaveLength(2 + 1);
});

test("images a client component shows later", async () => {
  const site = await build({
    "app/one.jpg": photo,
    "app/two.jpg": new Uint8Array([...photo, 0]),
    "app/three.jpg": new Uint8Array([...photo, 0, 0]),
    "gallery.tsx": `"use client";
import Image from "next/image";
import { useState } from "react";
export function Gallery({ photos }) {
  const [at, set] = useState(0);
  return <Image src={photos[at]} alt="" onClick={() => set(at + 1)} />;
}`,
    "app/page.tsx": page(
      "<main><Gallery photos={[one, two]} /><Image src={three} alt='' /></main>",
      `import Image from "next/image";
import one from "./one.jpg";
import two from "./two.jpg";
import three from "./three.jpg";
import { Gallery } from "../gallery";`,
    ),
  });
  const of = (name: string) => site.files().filter((file) => file.startsWith(`assets/${name}-`));
  expect(of("one")).toEqual(
    of("two").map((file) => file.replace(/two-.{8}/, /one-.{8}/.exec(of("one")[0]!)![0])),
  );
  expect(of("two").length).toBeGreaterThan(8);
  expect(of("three")).toHaveLength(1 + 1);
});

test.each<[Images, string]>([
  [
    { loaderFile: "./lib/loader.ts", loader: "custom" },
    "https://cdn.example.com/photo.jpg?w=828&q=75",
  ],
  [{ unoptimized: true }, "/photo.jpg"],
])("images another service resizes, or none: %o", async (images, src) => {
  const site = await build(
    {
      "public/photo.jpg": photo,
      "app/icon.jpg": photo,
      "lib/loader.ts": `"use client";
export default ({ src, width, quality }) => \`https://cdn.example.com\${src}?w=\${width}&q=\${quality || 75}\`;`,
      "gallery.tsx": `"use client";
import Image from "next/image";
import { useState } from "react";
export const Gallery = ({ more }) => {
  const [on, set] = useState(false);
  return <button onClick={() => set(!on)}>{on && <Image src={more} alt="" />}</button>;
};`,
      "app/page.tsx": page(
        `<main><Image src="/photo.jpg" alt="" width={400} height={300} /><Image src="data:image/gif;base64,R0" alt="" width={1} height={1} /><Gallery more={icon} /></main>`,
        `import Image from "next/image";
import icon from "./icon.jpg";
import { Gallery } from "../gallery";`,
      ),
      "app/now/page.tsx": `export const dynamic = "force-dynamic"; ${page("<Image src='/photo.jpg' alt='' fill />", 'import Image from "next/image";')}`,
    },
    { workers: true, images },
  );
  const html = site.read("index.html");
  expect(html.replaceAll("&amp;", "&")).toContain(`src="${src}"`);
  expect(html).toContain('src="data:image/gif;base64,R0"');
  expect(site.config()).not.toMatch(/IMAGES|_next\/image/);
  expect(site.files().filter((file) => file.endsWith(".webp"))).toEqual([]);
  if (images.loaderFile)
    expect(
      site
        .scripts()
        .map((file) => site.read(`assets/${file}`))
        .join(),
    ).toContain("cdn.example.com");
});

test("images with any name", async () => {
  const names = ["it's 50% off, (new)", "日本"];
  const site = await build({
    ...Object.fromEntries(names.map((name) => [`public/${name}.jpg`, photo])),
    ...Object.fromEntries(names.map((name) => [`app/${name}.jpg`, photo])),
    "app/page.tsx": `import Image from "next/image";
${names.map((name, i) => `import own${i} from ${JSON.stringify(`./${name}.jpg`)};`).join("\n")}
export default function Page() {
  return <main>${names.map((name, i) => `<Image src={own${i}} alt="" /><Image src=${JSON.stringify(`/${encodeURIComponent(name)}.jpg`)} alt="" width={200} height={100} />`).join("")}</main>;
}`,
  });
  const html = site.read("index.html");
  const files = [...html.matchAll(/src="([^"]+)"/g)].map(([, src]) => src!);
  expect(files).toHaveLength(4);
  expect(files.filter((file) => !file.endsWith(".webp"))).toEqual([]);
  expect(files.filter((file) => !site.has(decodeURIComponent(file)))).toEqual([]);
});

test("a Worker resizes images only when something can ask for one", async () => {
  const layout = {
    "app/layout.tsx": `import Image from "next/image";
export default ({ children }) => <html><body><Image src="/photo.jpg" alt="" fill />{children}</body></html>;`,
    "public/photo.jpg": photo,
    "app/page.tsx": page("<p />"),
  };
  const built = await build(layout, { workers: true });
  expect(built.hasWorker).toBe(false);
  expect(built.config()).not.toContain("IMAGES");
  expect(built.read("index.html")).toContain("/assets/photo-");
  const asking = await build(
    { ...layout, "app/now/page.tsx": `export const dynamic = "force-dynamic"; ${page("<p />")}` },
    { workers: true },
  );
  const { env, assets } = JSON.parse(asking.config());
  expect(env.IMAGES).toEqual({ type: "images" });
  expect(assets.runWorkerFirst).toContain("/_next/image");
});

test("MDX", async () => {
  const site = await build(
    {
      "mdx-components.tsx": "export const useMDXComponents = () => ({ em: 'b' });",
      "content/one.mdx": "---\ntitle: One\n---\n\nFirst *post*",
      "content/two.mdx": "+++\ntitle = 'Two'\n+++\n\nSecond ==mark==",
      "app/[slug]/page.tsx": `export const generateStaticParams = () => [{ slug: "one" }, { slug: "two" }];
export default async function Page({ params }) {
  const { slug } = await params;
  const { default: Post, frontmatter } = await import(\`../../content/\${slug}.mdx\`);
  return <article><h2>{frontmatter.title}</h2><Post components={{ p: "section" }} /></article>;
}`,
      "app/page.tsx": `const posts = import.meta.glob("../content/*.mdx", { eager: true });
export default () => Object.values(posts).map((post) => post.frontmatter.title).join();`,
      "app/docs/page.mdx": `export const metadata = { title: "Docs" }

\`\`\`js
"use server";
import { x } from "react-dom/nothing";
\`\`\`
`,
    },
    {
      mdx: {
        hastPlugins: [
          { name: "marks", element: { filter: ["code"], visit: () => void 0 } } as never,
        ],
      },
    },
  );
  expect(site.read("one.html")).toContain("<h2>One</h2><section>First <b>post</b></section>");
  expect(site.read("two.html")).toContain("<h2>Two</h2>");
  expect(site.read("index.html")).toContain("One,Two");
  expect(site.read("docs.html")).toContain("<title>Docs</title>");
  expect(site.read("docs.html")).toContain("&quot;use server&quot;");
});

const card = (more = "") => `import { ImageResponse } from "next/og";
${more}
export default async ({ params }) => new ImageResponse(<div>{(await params).slug}</div>, { width: 100, height: 50 });`;

test("social cards and icons that code draws", async () => {
  const site = await build({
    "app/icon.tsx": card(),
    "app/opengraph-image.tsx": card(
      'export const alt = "Card"; export const size = { width: 100, height: 50 };',
    ),
    "app/twitter-image.ts":
      'export const contentType = "text/plain"; export default () => new Response("text");',
    "app/page.tsx": page("<p />", 'export const metadata = { openGraph: { title: "T" } };'),
    "app/blog/[...slug]/page.tsx": page(
      "<p />",
      'export const generateStaticParams = () => [{ slug: ["a", "b c"] }];',
    ),
    "app/blog/[...slug]/opengraph-image.tsx": card(),
  });
  const size = (file: string) => site.bytes(file).readUInt32BE(16);
  for (const file of ["icon.png", "opengraph-image.png", "blog/a/b c/opengraph-image.png"])
    expect(size(file), file).toBe(100);
  const html = site.read("index.html");
  expect(html).toContain('<link rel="icon" href="/icon.png">');
  expect(html).toContain(
    '<meta property="og:image" content="/opengraph-image.png"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="100"><meta property="og:image:height" content="50"><meta property="og:image:alt" content="Card">',
  );
  expect(html).toContain('<meta name="twitter:image" content="/twitter-image.png">');
  expect(site.read("blog/a/b c.html")).toContain('content="/blog/a/b%20c/opengraph-image.png"');
  expect(site.read("_headers")).toContain("/twitter-image.png\n  content-type: text/plain");
  expect(site.read("_headers")).not.toContain("/icon.png");
});

test("WebAssembly is a module of the Worker, and isn't public", async () => {
  const site = await build(
    {
      "app/empty.wasm": new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]),
      "app/note.txt": "for the Worker",
      "app/file.txt": "for browsers",
      "app/page.tsx": page(
        "<p>{String(wasm instanceof WebAssembly.Module)} {note} {file}</p>",
        `import wasm from "./empty.wasm";
import note from "./note.txt";
import file from "./file.txt?url&no-inline";`,
      ),
    },
    { workers: true },
  );
  expect(site.read("index.html")).toMatch(/<p>true for the Worker \/assets\/file-/);
  expect(site.files().filter((name) => /wasm|note/.test(name))).toEqual([]);
  expect(site.files().filter((name) => /file-/.test(name))).toHaveLength(1);
});
