import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createLogger } from "vite";
import { afterAll, expect, test } from "vite-plus/test";

import { directiveOf, scanSources } from "../src/plugin/sources.ts";
import { build, clear, page } from "./site.ts";

afterAll(clear);

const COUNTER = `"use client";
import { useState } from "react";
export function Counter({ label, children }) {
  const [n, set] = useState(0);
  return <button onClick={() => set(n + 1)}>{label}{n}{children}</button>;
}`;
const use = (props: string) =>
  page(`<Counter ${props} />`, 'import { Counter } from "../counter";');

test("a page without client components has no JavaScript", async () => {
  const site = await build({
    "app/page.tsx": page("<h1>Hi</h1>"),
    "app/about/page.tsx": page("<p />"),
  });
  expect(site.read("index.html")).toContain("<body><h1>Hi</h1></body>");
  expect(site.read("index.html")).not.toContain('type="module"');
  expect(site.has("about.html")).toBe(true);
  expect(site.scripts()).toEqual([]);
});

test('"use client" without state is plain HTML', async () => {
  const site = await build({
    "counter.tsx": `"use client";
import Link from "next/link";
// Calls useState and setTimeout, in a comment.
export const Counter = ({ label }) => <Link href="/">{label}</Link>;`,
    "app/page.tsx": use('label="a"'),
  });
  expect(site.scripts()).toEqual([]);
  expect(site.read("index.html")).toContain('<a href="/">a</a>');
});

test("a page loads only the client components it shows", async () => {
  const site = await build({
    "counter.tsx": COUNTER,
    "app/page.tsx": use('label="a"'),
    "app/about/page.tsx": page("false && <Counter />", 'import { Counter } from "../../counter";'),
  });
  expect(site.read("index.html")).toContain('type="module"');
  expect(site.read("about.html")).not.toContain('type="module"');
});

test("props can't close their script", async () => {
  const site = await build({
    "counter.tsx": COUNTER,
    "app/page.tsx": use('label={"</script><img src=x onerror=alert(1)>"}'),
  });
  expect(site.read("index.html")).not.toContain("<img");
});

const BROWSER_LIB = {
  "node_modules/lib/package.json": `{ "name": "lib", "type": "module", "exports": "./index.js" }`,
  "node_modules/lib/index.js": `import "client-only";\nexport const Box = () => "box";`,
};

test("client-only in client components", async () => {
  const site = await build({
    ...BROWSER_LIB,
    "box.ts": 'import "client-only";\nexport { Box } from "lib";',
    "counter.tsx": COUNTER.replace(
      "import",
      'import "client-only";\nimport { Box } from "./box";\nimport',
    ).replace("{label}", "<Box />"),
    "app/page.tsx": use(""),
  });
  expect(site.read("index.html")).toContain("box");
  expect(site.scripts()).not.toEqual([]);
});

test.concurrent.each<[string, Record<string, string>, string, object?]>([
  [
    "a function prop",
    { "counter.tsx": COUNTER, "app/page.tsx": use("label={() => 1}") },
    '<Counter> is a client component and can\'t be sent a function in "label"',
  ],
  [
    "a handler in a server component",
    { "app/page.tsx": page("<button onClick={() => {}} />") },
    '/ (app/page.tsx): Error: <button onClick> needs a component in a file with "use client".',
  ],
  [
    "a hook in a server component",
    { "app/page.tsx": page("<Counter />", COUNTER.replace('"use client";', "")) },
    '/ (app/page.tsx): Error: <Counter> uses useState, so it needs a file with "use client".',
  ],
  [
    "cookies() without Workers",
    {
      "app/page.tsx": `import { cookies } from "next/headers";
export default async function Page() { return <p>{(await cookies()).size}</p>; }`,
    },
    "/ (app/page.tsx): cookies() needs a server. Use tinynext({ server: true }), or { workers: true }",
  ],
  [
    '"use server" without Workers',
    {
      "actions.ts": `"use server";\nexport async function save() {}`,
      "app/page.tsx": page("<form action={save} />", 'import { save } from "../actions";'),
    },
    'actions.ts: "use server" needs a server',
  ],
  [
    "middleware without a server",
    {
      "middleware.ts": `export function middleware() {}`,
      "app/page.tsx": page("<p />"),
    },
    "middleware.ts needs a server",
  ],
  [
    "revalidate that isn't a number",
    { "app/page.tsx": `export const revalidate = "60";\n${page("<p />")}` },
    `app/page.tsx: revalidate = "60" isn't supported`,
  ],
  [
    "a javascript: redirect",
    {
      "app/page.tsx": `import { redirect } from "next/navigation";
export default function Page() { redirect("java\\nscript:alert(1)"); }`,
    },
    "A redirect can't be to a javascript: URL",
  ],
  [
    "an action that uses a variable from around it",
    {
      "app/page.tsx": `export default async function Page({ params }) {
  const { id } = await params;
  return <form action={async () => { "use server"; console.log(id); }} />;
}`,
    },
    "app/page.tsx: a server action uses id from the function around it",
    { server: true },
  ],
  [
    "an error in a page",
    { "app/page.tsx": `export default function Page() { throw new Error("broke"); }` },
    "/ (app/page.tsx): Error: broke",
  ],
  [
    "server-only in the browser",
    {
      "counter.tsx": COUNTER.replace("import", 'import "server-only";\nimport'),
      "app/page.tsx": use('label="a"'),
    },
    "counter.tsx imports server-only, and it's used in the browser",
  ],
])("%s stops the build", async (_, files, message, options) => {
  await expect(build(files, options)).rejects.toThrow(message);
});

const file = (text: string) => ({
  "app/page.tsx": page("<p />"),
  "app/made/route.ts": text,
});

test("what can cross to a client component", async () => {
  const site = await build({
    "counter.tsx": COUNTER.replace("{label}", ""),
    "app/page.tsx": use(
      "label={{ day: new Date(0), map: new Map([[1, new Set(['a'])]]), later: Promise.resolve(2), n: NaN }}",
    ),
  });
  const sent = /<!--\$i0(.*?)-->/.exec(site.read("index.html"))![1]!;
  expect(JSON.parse(sent)[1].label).toEqual({
    day: { $t: "Date", $v: 0 },
    map: { $t: "Map", $v: [[1, { $t: "Set", $v: ["a"] }]] },
    later: { $t: "Promise", $v: 2 },
    n: { $t: "Number", $v: "NaN" },
  });
  expect(site.scripts().some((name) => site.read("assets/" + name).includes("Date,"))).toBe(true);
});

test("client components a package has in other files", async () => {
  const part = (name: string) => `"use client";
import { createElement as h, useState } from "react";
export function ${name}({ children }) {
  const [n, set] = useState("${name} ");
  return h("button", { onClick: () => set("") }, n, children);
}`;
  const site = await build({
    "node_modules/ui/package.json": `{ "name": "ui", "type": "module", "exports": { ".": "./index.js", "./parts": "./parts.js" } }`,
    "node_modules/ui/index.js": `import * as Whole from "./parts.js";
export { Named, Named as Renamed } from "./named.js";
export * as Parts from "./parts.js";
export * from "./rest.js";
export { Whole };
export const useNothing = () => "nothing";`,
    "node_modules/ui/parts.js": `export { First as Root, Unused } from "./more.js";
export const name = "parts ";`,
    "node_modules/ui/rest.js": `export * from "./index.js";
export * from "./named.js";
export { default as Default } from "./default.js";`,
    "node_modules/ui/more.js": `export { First } from "./first.js";\nexport { Unused } from "./unused.js";`,
    "node_modules/ui/named.js": part("Named"),
    "node_modules/ui/first.js": part("First"),
    "node_modules/ui/unused.js": part("Unused"),
    "node_modules/ui/default.js": part("Default").replace("function Default", "default function"),
    "app/page.tsx": page(
      "<main><Renamed /><Parts.Root>{Parts.name}</Parts.Root><Whole.Root /><All.Root /><Default />{useNothing()}</main>",
      'import { Default, Parts, Renamed, Whole, useNothing } from "ui";\nimport * as All from "ui/parts";',
    ),
  });
  const html = site.read("index.html");
  expect(html.match(/<!--\$i\d/g)).toHaveLength(5);
  expect(html.replace(/<!--.*?-->/g, "")).toContain(
    "<button>Named </button><button>First parts </button><button>First </button><button>First </button><button>Default </button>nothing",
  );
  const scripts = site.scripts().map((name) => site.read("assets/" + name));
  for (const name of ["Named", "First", "Default"])
    expect(scripts.filter((code) => code.includes(`${name} `))).toHaveLength(1);
  expect(scripts.some((code) => code.includes("Unused "))).toBe(false);
});

test("a package's client components from the site's own files", async () => {
  const part = (name: string) =>
    `export function ${name}() { const [n] = useState("${name}"); return n; }\n`;
  const site = await build({
    "node_modules/ui/package.json": `{ "name": "ui", "type": "module", "exports": { ".": "./index.js", "./parts": "./parts.js", "./text": "./text.js" } }`,
    "node_modules/ui/parts.js": `"use strict";\n"use client";\nimport { useState } from "react";\n${part("Root")}${part("Item")}${part("Unused")}`,
    "node_modules/ui/index.js": `export * as Menu from "./parts.js";\nexport { Root, Item } from "./parts.js";\nexport const label = "a label";`,
    "node_modules/ui/text.js": `export const Text = () => "text";`,
    "components/some.ts": `export { Root as Some, label, Menu } from "ui";\nexport { Text } from "ui/text";`,
    "components/every.ts": `export * from "ui/parts";`,
    "components/named.ts": `export * as Named from "ui/parts";`,
    "app/page.tsx": `import { Some, label, Menu, Text } from "../components/some";
import { Item } from "../components/every";
import { Named } from "../components/named";
import * as Ui from "ui/parts";
import dynamic from "next/dynamic";
const Later = dynamic(() => import("ui").then((all) => all.Root));
export default function Page() {
  return <main title="Ui.Text">{label}<Text /><b><Some /></b><i><Item /></i><u><Named.Root /></u><s><Menu.Item /></s><p><Ui.Root /></p><em><Later /></em>{String(Ui.Nope)}{"Ui"}</main>;
}`,
  });
  const html = site.read("index.html").replace(/<\/?tn-[^>]*>/g, "");
  expect(html).toContain("a labeltext");
  expect(html.match(/Root|Item/g)).toHaveLength(6);
  expect(html).toContain("undefined");
  const code = site.scripts().map((file) => site.read(`assets/${file}`));
  expect(code.join()).not.toContain("Unused");
  expect(site.read("index.html").match(/"C?[0-9a-f]{8}"|i="[0-9a-f]{8}"/g)?.length).toBeTruthy();
});

test("a page's styles are in the order its files import them", async () => {
  const pad = (name: string) => `.${name} { color: red; content: "${"x".repeat(5000)}" }`;
  const files = {
    "first.css": pad("first"),
    "button.css": pad("button"),
    "last.css": pad("last"),
    "other.css": pad("other"),
    "button.tsx": `import "./button.css";\nexport const Button = () => <b>b</b>;`,
    "app/page.tsx": page(
      "<Button />",
      `import "../first.css";\nimport { Button } from "../button";\nimport "../last.css";`,
    ),
    "app/about/page.tsx": page(
      "<Button />",
      `import "../../other.css";\nimport { Button } from "../../button";`,
    ),
    "app/plain/page.tsx": page("<p />"),
  };
  const site = await build(files);
  const order = (file: string) =>
    [...site.read(file).matchAll(/href="\/(assets\/[^"]+\.css)"/g)].flatMap(([, css]) =>
      [...site.read(css!).matchAll(/\.(first|button|last|other)\b/g)].map(([, name]) => name),
    );
  expect(order("about.html")).toEqual(["other", "button"]);
  expect(order("index.html").indexOf("first")).toBeLessThan(order("index.html").indexOf("button"));
  expect(order("index.html")).toContain("last");
  expect(order("plain.html")).toEqual([]);

  const whole = await build(files, {}, { cssCodeSplit: false });
  expect(whole.read("plain.html")).toMatch(/href="\/assets\/[^"]+\.css"/);
});

test("code in a text is only text", async () => {
  const sample = "'use client'; { 'use server'; 'use cache' }";
  const site = await build({
    "counter.tsx": `"use client";
import React, { useState } from "react";
export function Counter() {
  const [n, set] = useState(0);
  return <button onClick={() => set(n + 1)}>{React.Children.count(null)}{\`
import React, { useState } from "react";
  "use server";
\`}</button>;
}`,
    "app/page.tsx": `import { Counter } from "../counter";
const own = new URL("./icon.svg", import.meta.url).protocol;
const text = \`new URL("./none.png", import.meta.url)\`;
export default function Page() {
  return <main><Counter /><pre>{"${sample}"}{\`
  "use server";
  "use cache";
\`}</pre>{own}{text}</main>;
}`,
    "app/icon.svg": `<svg xmlns="http://www.w3.org/2000/svg" />`,
  });
  expect(site.read("index.html")).toContain("new URL(&quot;./none.png&quot;, import.meta.url)");
  const code = site.scripts().map((file) => site.read(`assets/${file}`));
  expect([site.read("index.html"), ...code].join()).toContain("import React, { useState } from");
  // 60 comments took longer than anyone would wait.
  expect(directiveOf("a.ts", "/* a */\n".repeat(60) + "code")).toBe(undefined);
  expect(directiveOf("a.ts", "/* a **/ // b\n'use strict'; \"use client\"")).toBe("client");
});

test("imports in comments and strings aren't imports", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scan-"));
  fs.writeFileSync(
    path.join(root, "page.tsx"),
    `// import Gone from "commented";\nconst text = "import Said from 'said'";\nimport { Card, helper } from "ui";\nexport { Badge } from "ui";`,
  );
  fs.writeFileSync(
    path.join(root, "post.mdx"),
    `import Chart from "charts";\n\nWrite import Prose from "prose" to use it.`,
  );
  const { packages } = scanSources(root, []);
  fs.rmSync(root, { recursive: true });
  expect(new Map(packages)).toEqual(
    new Map([
      ["ui", ["Card", "Badge"]],
      ["charts", ["default"]],
    ]),
  );
});

test.each([
  `export const Mine = () => <form action={(data) => alert(data)}><button>Go</button></form>;`,
  `export const Mine = () => <form><button formAction={(data) => alert(data)}>Go</button></form>;`,
  `if (globalThis.addEventListener) addEventListener("scroll", () => {});\nexport const Mine = () => <p>a</p>;`,
  `started();\nfunction started() {}\nexport const Mine = () => <p>a</p>;`,
])("runs in the browser: %s", async (code) => {
  const site = await build({
    "mine.tsx": `"use client";\n${code}`,
    "app/page.tsx": page("<Mine />", 'import { Mine } from "../mine";'),
  });
  expect(site.read("index.html")).toContain('type="module"');
});

test("import() of a template that starts with a tsconfig path", async () => {
  const site = await build({
    "tsconfig.json": `{
      // As create-next-app has it.
      "compilerOptions": { "paths": { "@/*": ["./*"] } },
    }`,
    "posts/a.ts": `export const text = "post a";`,
    "posts/b.ts": `export const text = "post b";`,
    "app/[name]/page.tsx": `export const generateStaticParams = () => [{ name: "a" }, { name: "b" }];
export default async function Page({ params }) {
  const { text } = await import(\`@/posts/\${(await params).name}.ts\`);
  return <p>{text}</p>;
}`,
  });
  expect(site.read("a.html")).toContain("<p>post a</p>");
  expect(site.read("b.html")).toContain("<p>post b</p>");
});

test("tsconfig paths from a file it extends", async () => {
  const site = await build({
    "../base.json": `{ "compilerOptions": { "paths": { "~/*": ["./common/*"] } } }`,
    "../common/notes/c.ts": `export const text = "note c";`,
    "tsconfig.json": `{ "extends": "../base.json" }`,
    "app/notes/[name]/page.tsx": `export const generateStaticParams = () => [{ name: "c" }];
export default async function Page({ params }) {
  const { text } = await import(\`~/notes/\${(await params).name}.ts\`);
  return <p>{text}</p>;
}`,
  });
  expect(site.read("notes/c.html")).toContain("<p>note c</p>");
});

test("code from outside the project", async () => {
  const site = await build(
    {
      "../shared/package.json": `{ "name": "shared", "type": "module" }`,
      "../shared/actions.ts": `"use server";\nexport async function send() {}`,
      "../shared/where.tsx": `"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
export const Where = () => <Link href="/" onNavigate={() => {}}>{useParams().one}</Link>;`,
      "app/[one]/page.tsx": `import { send } from "../../../shared/actions";
import { Where } from "../../../shared/where";
export const generateStaticParams = () => [{ one: "a" }];
export default function Page() { return <form action={send}><Where /></form>; }`,
    },
    { workers: true },
  );
  expect(site.read("a.html")).toContain('{"one":"a"}');
  expect(site.config()).toContain("/_actions/*");
  const [, id] = /action="\/_actions\/(\w+\/send)"/.exec(site.read("a.html"))!;
  expect(site.bundle()).toContain(id);
});

test("a package that uses React 19, and one that doesn't", async () => {
  const library = (code: string) => ({
    "node_modules/lib/package.json": `{ "name": "lib", "type": "module", "exports": "./index.js" }`,
    "node_modules/lib/index.js": `"use client";\n${code}`,
    "app/page.tsx": page("<Lib />", 'import { Lib } from "lib";'),
  });
  const size = (site: Awaited<ReturnType<typeof build>>) =>
    site.scripts().reduce((sum, name) => sum + site.read("assets/" + name).length, 0);
  const body = "h('button', { onClick: () => startTransition(() => set(1)) }, n)";
  const named = await build(
    library(`import { createElement as h, startTransition, useOptimistic } from "react";
export function Lib() { const [n, set] = useOptimistic(7); return ${body}; }`),
  );
  expect(named.read("index.html")).toContain("<button>7</button>");
  const whole = await build(
    library(`import React from "react";
export function Lib() { const [n] = React.useOptimistic(8); return React.createElement("b", null, n); }`),
  );
  expect(whole.read("index.html")).toContain("<b>8</b>");
  const before = await build(
    library(`import { createElement as h, startTransition, useState } from "react";
export function Lib() { const [n, set] = useState(9); return ${body}; }`),
  );
  expect(before.read("index.html")).toContain("<button>9</button>");
  expect(size(before)).toBeLessThan(size(named));
});

test("small code that client components share is in one file, and large code in its own", async () => {
  /** Source that doesn't get much smaller. */
  const long = (from: number, size: number) =>
    JSON.stringify(
      Array.from({ length: size }, (_, i) =>
        Math.sin(from + i)
          .toString(36)
          .slice(3),
      ).join(""),
    );
  const component = (name: string, from: number, uses: string[]) => ({
    [`${name}.tsx`]: `"use client";
import { useState } from "react";
${uses.map((one) => `import { ${one} } from "./${one}";`).join("\n")}
export const hydrate = "visible";
const own = ${long(from, 1500)};
export function ${name}() { const [n, set] = useState(0); return <button onClick={() => set(n + 1)}>{n}{[${uses.join()}].map((one) => one.length)}{own[n]}</button>; }`,
  });
  const site = await build({
    ...component("A", 1, ["all", "ac", "large"]),
    ...component("B", 2000, ["all", "bc", "large"]),
    ...component("C", 4000, ["all", "ac", "bc"]),
    "all.ts": 'export const all = ["in all"];',
    "ac.ts": 'export const ac = ["in ac"];',
    "bc.ts": 'export const bc = ["in bc"];',
    "large.ts": `export const large = ["in large", ${long(6000, 1500)}];`,
    "app/page.tsx": page(
      "<><A /><B /><C /></>",
      'import { A } from "../A";\nimport { B } from "../B";\nimport { C } from "../C";',
    ),
  });
  const code = site.scripts().map((name) => [name, site.read(`assets/${name}`)] as const);
  const having = (part: string) => code.filter(([, one]) => one.includes(part));
  expect(having("in all")).toHaveLength(1);
  expect(having("in ac")).toEqual(having("in all"));
  expect(having("in bc")).toEqual(having("in all"));
  const [[large, text] = ["", ""]] = having("in large");
  expect(text).not.toContain("in all");
  // Only those that use the large one fetch it.
  expect(having(`./${large}`).map(([name]) => name[0])).toEqual(["A", "B"]);
});

test("resource hints go into the head", async () => {
  const site = await build({
    "app/page.tsx": `import { preconnect, preinit, preload } from "react-dom";
export default function Page() {
  preload("/a.woff2", { as: "font", type: "font/woff2" });
  preload("/a.woff2", { as: "font", type: "font/woff2" });
  preconnect("https://x.dev");
  preinit("/a.js", { as: "script" });
  return <p />;
}`,
  });
  const head = site.read("index.html").split("</head>")[0]!;
  expect(head).toContain(
    '<link rel="preload" href="/a.woff2" crossorigin="" as="font" type="font/woff2">',
  );
  expect(head.match(/a\.woff2/g)).toHaveLength(1);
  expect(head).toContain('<link rel="preconnect" href="https://x.dev">');
  expect(head).toContain('<script src="/a.js" async=""></script>');
});

test("a priority image preloads on a page that doesn't import react", async () => {
  const site = await build({
    "public/a.svg": '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    "app/page.tsx": `import Image from "next/image";
export default function Page() {
  return <Image src="/a.svg" alt="" width={10} height={10} priority />;
}`,
  });
  expect(site.read("index.html").split("</head>")[0]).toContain(
    '<link rel="preload" href="/a.svg" as="image" fetchpriority="high">',
  );
});

test("tags React moves to the head", async () => {
  const site = await build({
    "components/inside.tsx": `"use client";
import { useState } from "react";
export function Inside({ children }) {
  const [on, set] = useState(false);
  return <div onClick={() => set(!on)}>{on}<meta name="inside" /><svg><title>mine</title></svg>{children}</div>;
}`,
    "app/page.tsx": `import { Inside } from "../components/inside";
export const metadata = { title: "Metadata" };
const shared = <meta name="shared" content="1 > 0" />;
function Part() {
  return (
    <section>
      <link rel="stylesheet" href="/late.css" precedence="high" />
      <link rel="stylesheet" href="/base.css" precedence="low" />
      <style href="own" precedence="high">{'a > b::before{content:"x"}</' + 'style>'}</style>
      <script async src="/part.js" />
      <script>{'if (1 < 2) say("hi")'}</script>
    </section>
  );
}
export default () => (
  <main>
    <title>A & B</title>
    <svg><title>icon</title><style>.a{'{'}{'}'}</style></svg>
    <noscript><link rel="preload" href="/no.css" /></noscript>
    <meta itemProp="price" content="1" />
    <link rel="stylesheet" href="/body.css" />
    <Part /><Part />{shared}{shared}
    <Inside><link rel="canonical" href="/" /></Inside>
  </main>
);`,
  });
  const [head = "", body = ""] = site.read("index.html").split("</head>");
  expect(head).toContain("<title>A &amp; B</title>");
  expect(head).not.toContain("Metadata");
  expect(head).toContain(
    '<meta name="shared" content="1 > 0"/><link rel="canonical" href="/"/><link rel="stylesheet" href="/late.css" data-precedence="high"/><style data-href="own" data-precedence="high">a > b::before{content:"x"}</\\73 tyle></style><link rel="stylesheet" href="/base.css" data-precedence="low"/>',
  );
  expect(head.match(/part\.js/g)).toHaveLength(1);
  expect(body).toContain("<main><svg><title>icon</title>");
  expect(body).toContain('<noscript><link rel="preload" href="/no.css"/></noscript>');
  expect(body).toContain(
    '<meta itemprop="price" content="1"/><link rel="stylesheet" href="/body.css"/>',
  );
  expect(body).toContain('<script>if (1 < 2) say("hi")</script>');
  expect(body).toContain('<meta name="inside"/><svg><title>mine</title></svg>');
  expect(body).not.toMatch(/canonical|\$head/);
});

test("text can't leave its script, and no link is code", async () => {
  const site = await build({
    "app/layout.tsx": `export default ({ children }) => <html lang="en" className="[&>body]:m-0"><body>{children}</body></html>;`,
    "app/page.tsx": page(
      "<main><Script id='a'>{text}</Script><Script strategy='lazyOnload'>{text}</Script><script>{text}</script><a href={' java\\nscript:alert(1)'}>x</a><a href='/javascript:'>y</a></main>",
      `import Script from "next/script";\nconst text = 'x="</script><i><!--<script>"';`,
    ),
  });
  const html = site.read("index.html");
  expect(html).not.toMatch(/<\/script><i>|<!--<script|alert\(/);
  expect(html).toContain('<html lang="en" class="[&amp;>body]:m-0"><head><meta charset');
  expect(html).toContain('href="/javascript:"');
});

test("templates, next/root-params and a client page", async () => {
  const site = await build({
    "app/[lang]/layout.tsx": `import { lang } from "next/root-params";
export const generateStaticParams = () => [{ lang: "en" }, { lang: "fr" }];
export default async function Layout({ children }) {
  return <html lang={await lang()}><body><b>{children}</b></body></html>;
}`,
    "app/[lang]/template.tsx": `export default ({ children }) => <i>{children}</i>;`,
    "app/[lang]/page.tsx": `"use client";
import { use, useState } from "react";
export default function Page({ params }) {
  const [n, set] = useState(0);
  return <button onClick={() => set(n + 1)}>{use(params).lang}{n}</button>;
}`,
  });
  const html = site.read("fr.html");
  expect(html).toMatch(/<html lang="fr">.*<b><i><!--\$i0.*<button>fr0<\/button>/);
});

test("what a built route.ts answers is kept", async () => {
  const site = await build({
    ...file(`export const GET = () => new Response(new Uint8Array([137, 80, 255, 0]), {
  headers: { "content-type": "image/png", "x-own": "1" },
});`),
    "app/away/route.ts": `export const GET = () => Response.redirect("https://x.dev/", 302);`,
    "app/own/route.ts": `import { redirect } from "next/navigation";
export const GET = () => redirect("https://x.dev/日");`,
  });
  expect([...site.bytes("made")]).toEqual([137, 80, 255, 0]);
  expect(site.read("_headers")).toMatch(/\/made\n  content-type: image\/png\n  x-own: 1/);
  expect(site.read("_redirects")).toContain("/away https://x.dev/ 302");
  expect(site.read("_redirects")).toContain("/own https://x.dev/%E6%97%A5 307");
});

test("only what a React import uses is in the script", async () => {
  const site = async (code: string) => {
    const made = await build({ "counter.tsx": code, "app/page.tsx": use('label="a"') });
    return made.scripts().reduce((size, name) => size + made.bytes("assets/" + name).length, 0);
  };
  const named = await site(COUNTER);
  const whole = COUNTER.replace("{ useState }", "React, { useState }");
  expect(await site(whole)).toBe(named);
  expect(await site(whole.replace("useState(0)", "React.useState(0)"))).toBe(named);
  const memo = COUNTER.replace("{ useState }", "{ memo, useState }");
  expect(await site(memo)).toBe(named);
  const used = memo.replace("useState(0)", "useState(() => memo.length)");
  expect(await site(used)).toBeGreaterThan(named + 2000);
});

/** The rest of a page's script, which the page fetches when it's time. */
const scriptOf = (site: Awaited<ReturnType<typeof build>>) =>
  site.read("assets/" + site.scripts().find((name) => name.startsWith("rest-")));

test("a client component with a large library is fetched on its own", async () => {
  const library = {
    "node_modules/big/package.json": `{ "name": "big", "type": "module", "exports": "./index.js" }`,
    "node_modules/big/index.js": `export const big = () => "${"a big library ".repeat(3000)}";`,
    "counter.tsx": COUNTER.replace(
      '"use client";',
      '"use client";\nimport { big } from "big";',
    ).replace("{label}", "{big()}"),
    "box.tsx": COUNTER.replace("Counter", "Box"),
  };
  const [alone, inside, onRequest] = await Promise.all([
    build({ ...library, "app/page.tsx": use('label="a"') }),
    build({
      ...library,
      "app/page.tsx": page(
        "<Box><Counter /></Box>",
        'import { Counter } from "../counter";\nimport { Box } from "../box";',
      ),
    }),
    build(
      {
        ...library,
        "app/page.tsx": `export const dynamic = "force-dynamic";\n${use('label="a"')}`,
      },
      { server: true },
    ),
  ]);
  expect(scriptOf(alone)).toMatch(/import\(.\.\/counter-/);
  expect(scriptOf(inside)).toMatch(/import\(.\.\/counter-/);
  expect(onRequest.scripts().some((name) => name.startsWith("counter-"))).toBe(true);
});

test('dynamic = "force-static" reads the request as empty, and "error" stops the build', async () => {
  const reads = (dynamic: string) => ({
    "app/page.tsx": `import { cookies, headers } from "next/headers";
export const dynamic = "${dynamic}";
export default async function Page({ searchParams }) {
  const [all, agent, search] = await Promise.all([cookies(), headers(), searchParams]);
  return <p id="read">{all.size} {String(agent.get("user-agent"))} {Object.keys(search).length}</p>;
}`,
  });
  const [site] = await Promise.all([
    build(reads("force-static")),
    expect(build(reads("error"), { server: true })).rejects.toThrow(
      'can\'t be read with dynamic = "error"',
    ),
  ]);
  expect(site.read("index.html")).toContain('<p id="read">0 null 0</p>');
});

test("a page that caught what it read isn't built", async () => {
  const site = await build(
    {
      "app/page.tsx": `import { cookies } from "next/headers";
export default async function Page() { try { await cookies(); } catch {} return <p>guest</p>; }`,
      "app/forced/page.tsx": `export const dynamic = "force-dynamic";\n${page("<p />")}`,
      "app/about/page.tsx": page("<p />"),
    },
    { server: true },
  );
  expect(site.has("index.html")).toBe(false);
  expect(site.has("forced.html")).toBe(false);
  expect(site.has("about.html")).toBe(true);
});

test("a component that caught what it read is no part of a built page", async () => {
  const cases: [string, string, string?, string?][] = [
    ["a", '"menu"'],
    ["b", '"menu"', "await both()"],
    ["c", '"menu"', "await given", "getUser()"],
    ["d", '"menu"', "await cached()"],
    ["e", "await getUser().catch(() => null)"],
    ["f", "await cached().catch(() => null)", "await cached()"],
    ["g", "await caught()", "await caught(); await getUser()"],
  ];
  const site = await build(
    {
      "user.ts": `import { cookies, headers } from "next/headers";
import { cache } from "react";
export const getUser = async () => (await cookies()).get("user")?.value;
export const cached = cache(getUser);
export const caught = cache(async () => { try { return await getUser(); } catch { return null; } });
export const both = () => Promise.all([cookies(), headers()]);`,
      ...Object.fromEntries(
        cases.map(([name, menu, cart = "await getUser()", given = "null"]) => [
          `app/${name}/page.tsx`,
          `import { Suspense } from "react";
import * as user from "../../user";
const { getUser, cached, caught, both } = user;
async function Menu({ given }) { return <b>{${menu}}</b>; }
async function Cart({ given }) { ${cart}; return <i>cart</i>; }
export default function Page() {
  return <main><Suspense fallback="…"><Cart given={${given}} /></Suspense><Menu /></main>;
}`,
        ]),
      ),
    },
    { server: true },
  );
  for (const name of ["a", "b", "c", "d"]) expect(site.has(`${name}.html`), name).toBe(true);
  for (const name of ["e", "f", "g"]) expect(site.has(`${name}.html`), name).toBe(false);
});

test("an action nothing imports has no endpoint", async () => {
  const site = await build(
    {
      "actions.ts": `"use server";\nexport async function save() {}`,
      "app/page.tsx": page("<h1>Hi</h1>"),
    },
    { workers: true },
  );
  expect(site.hasWorker).toBe(false);
});

test("a Worker of the site's own, set up by another plugin", async () => {
  const site = await build(
    {
      "entry.ts": `import { DurableObject } from "cloudflare:workers";
import site from "tinynext/worker";
export class App extends DurableObject {}
export default {
  fetch: (request, env, ctx) =>
    new URL(request.url).pathname.startsWith("/api/") ? new Response("api") : site.fetch(request, env, ctx),
};`,
      "beside.ts": `export default { fetch: () => new Response("beside") };`,
      "app/page.tsx": `import { Suspense } from "react";
import { cookies } from "next/headers";
import { env } from "cloudflare:workers";
async function Name() { return <p>{String(await cookies())}</p>; }
export default () => (
  <Suspense fallback={"built with " + Object.keys(env).sort()}><Name /></Suspense>
);`,
    },
    { workers: true },
    {},
    [
      {
        name: "its-worker",
        api: {
          tinynext: {
            workers: {
              config: (config: object) => ({
                ...config,
                worker: {
                  name: "own",
                  entrypoint: "./entry.ts",
                  compatibilityDate: "2026-11-01",
                  compatibilityFlags: ["nodejs_compat"],
                  exports: { App: { type: "durable-object", storage: "sqlite" } },
                  env: {
                    APP: { type: "durable-object", worker: "own", exportName: "App" },
                    THEIRS: { type: "durable-object", worker: "other", exportName: "Their" },
                    OTHER: { type: "worker", worker: "beside" },
                    LATER: { type: "queue", name: "later" },
                    LOADER: { type: "worker-loader" },
                    WORDS: { type: "kv" },
                  },
                  triggers: [{ type: "queue", name: "later" }],
                  assets: { runWorkerFirst: ["/api/*"] },
                },
              }),
              auxiliaryWorkers: [
                {
                  config: {
                    name: "beside",
                    entrypoint: "./beside.ts",
                    compatibilityDate: "2026-11-01",
                  },
                },
              ],
            },
          },
        },
      },
    ],
  );
  // Cloudflare's plugin has its options, which come after it's made.
  expect(site.has("../../beside/worker.config.json")).toBe(true);
  expect(site.read("index.html")).toContain("built with LATER,LOADER,OTHER,THEIRS,WORDS");
  expect(site.bundle()).toContain('"/api/"');
  const { exports, assets } = JSON.parse(site.config()) as {
    exports: object;
    assets: { runWorkerFirst: string[] };
  };
  expect(exports).toHaveProperty("App");
  expect(assets.runWorkerFirst).toEqual(["/api/*", "/_live"]);
});

test("a Worker of the site's own on a site of static pages has no empty rule list", async () => {
  const site = await build(
    {
      "entry.ts": `import site from "tinynext/worker";
export default { fetch: (request, env, ctx) => site.fetch(request, env, ctx) };`,
      "app/page.tsx": page("<p>hello</p>"),
    },
    { workers: true },
    {},
    [
      {
        name: "its-worker",
        api: {
          tinynext: {
            workers: {
              config: ({ worker, ...config }: { worker: object }) => ({
                ...config,
                worker: { ...worker, entrypoint: "./entry.ts" },
              }),
            },
          },
        },
      },
    ],
  );
  const { assets } = JSON.parse(site.config()) as { assets: object };
  expect(assets).not.toHaveProperty("runWorkerFirst");
});

test("more on request than Cloudflare takes rules for", async () => {
  const site = await build(
    {
      "app/page.tsx": page("<p>hello</p>"),
      ...Object.fromEntries(
        Array.from({ length: 120 }, (_, i) => [
          `app/p${i}/page.tsx`,
          `import { cookies } from "next/headers";
export default async function Page() { return <p>{(await cookies()).size}</p>; }`,
        ]),
      ),
    },
    { workers: true },
    {},
    [
      {
        name: "its-worker",
        api: {
          tinynext: {
            workers: {
              config: ({ worker, ...config }: { worker: object }) => ({
                ...config,
                worker: { ...worker, assets: { runWorkerFirst: ["/api/*", "!/api/docs"] } },
              }),
            },
          },
        },
      },
    ],
  );
  const { assets } = JSON.parse(site.config()) as { assets: { runWorkerFirst: string[] } };
  expect(assets.runWorkerFirst).toEqual(["!/api/docs", "/*", "!/assets/*", "!/", "!/404"]);
});

test("a package's server code for tinynext", async () => {
  const files = {
    "node_modules/words/package.json": JSON.stringify({
      name: "words",
      type: "module",
      exports: { ".": { tinynext: "./server.js", "react-server": "./no.js", default: "./all.js" } },
    }),
    "node_modules/words/server.js": 'export const where = "server";',
    "node_modules/words/all.js": 'export const where = "browser";',
    "where.tsx": `"use client";
import { useState } from "react";
import { where } from "words";
export function Where() { const [at] = useState(where); return <b>{at}</b>; }`,
    "app/page.tsx": page("<Where />", 'import { Where } from "../where";'),
  };
  for (const workers of [false, true]) {
    const site = await build(files, { workers });
    expect(site.read("index.html")).toMatch(/<b>server<\/b>/);
    const scripts = site.scripts().map((name) => site.read(`assets/${name}`));
    expect(site.read("index.html") + scripts.join()).toMatch(/["'`]browser["'`]/);
  }
});

test("build.target and build.assetsDir", async () => {
  const site = await build(
    {
      "counter.tsx": COUNTER,
      "app/a.css": ".a { inset-inline: 1px }",
      "app/page.tsx": page(
        '<Counter label="a" />',
        'import "./a.css";import { Counter } from "../counter";',
      ),
    },
    {},
    { target: "safari14", assetsDir: "files" },
  );
  expect(site.read("index.html")).toContain(".a{left:1px;right:1px}");
  expect(site.read("index.html")).toContain('href="/files/');
  expect(site.read("_headers")).toContain("/files/*");
});

const BIG_CSS = Array.from({ length: 300 }, (_, i) => `.big${i} { order: ${i} }`).join("\n");
const linksOf = (text: string) =>
  [...text.matchAll(/^(\/.*)\n {2}Link: (.*)$/gm)].map(([, at, link]) => [at, link]);

test("a page's styles are in its Link header", async () => {
  const site = await build(
    {
      "app/big.css": BIG_CSS,
      "app/small.css": ".small { order: 1 }",
      "app/layout.tsx": `export default ({ children }) => <html><body>{children}</body></html>;`,
      "app/page.tsx": page("<p />", 'import "./small.css";'),
      "app/about/page.tsx": page("<p />", 'import "../big.css";'),
      "app/not-found.tsx": page("<p />", 'import "./big.css";'),
      "app/asked/page.tsx": `import "../big.css";
export const dynamic = "force-dynamic";
export default () => <p />;`,
      "public/_headers": "/about\n  Link: </own.png>; rel=preload; as=image",
    },
    { server: true },
  );
  const href = /<link rel="stylesheet" href="([^"]+)">/.exec(site.read("about.html"))![1]!;
  const link = `<${href}>; rel=preload; as=style`;
  // Small styles are in the page, and no path is the 404 page's.
  expect(linksOf(site.read("_headers"))).toEqual([
    ["/about", "</own.png>; rel=preload; as=image"],
    ["/about", link],
  ]);
  const { default: app } = await import(path.join(site.dir, "dist/server/handler.js"));
  const linkAt = async (at: string) =>
    (await app.fetch(new Request(`http://localhost${at}`))).headers.get("link");
  expect(await linkAt("/about")).toBe(`</own.png>; rel=preload; as=image, ${link}`);
  expect(await linkAt("/asked")).toBe(link);
  expect(await linkAt("/")).toBe(null);
});

test("_headers has no more rules than Cloudflare takes", async () => {
  const site = await build({
    "app/big.css": BIG_CSS,
    "app/page.tsx": page("<p />", 'import "./big.css";'),
    "app/blog/[slug]/page.tsx": `import "../../big.css";
export const generateStaticParams = () => Array.from({ length: 120 }, (_, i) => ({ slug: "a" + i }));
export default () => <p />;`,
    "app/z/page.tsx": page("<p />", 'import "../big.css";'),
    "public/_headers": "# Own\n/own\n  X-Own: 1",
  });
  const headers = site.read("_headers");
  expect(headers.match(/^\//gm)).toHaveLength(100);
  expect(linksOf(headers).map(([at]) => at)).toEqual(expect.arrayContaining(["/", "/z"]));
});

const waiting = (start: string, name = "Counter") =>
  COUNTER.replace("Counter", name).replace(
    '"use client";',
    `"use client";\nexport const hydrate = "${start}";`,
  );

test("a page loads no Preact with itself", async () => {
  await Promise.all(
    [undefined, "use", "visible", "idle"].map(async (start) => {
      const code = start ? waiting(start) : COUNTER;
      const site = await build({ "counter.tsx": code, "app/page.tsx": use('label="a"') });
      const html = site.read("index.html");
      expect(
        [...html.matchAll(/modulepreload" href="\/assets\/([a-z]+)-/g)].map(([, name]) => name),
      ).toEqual(["wake"]);
      expect(html).toMatch(/\(\["\/assets\/rest-\w+-[\w-]+\.js","\/assets\/runtime-/);
      expect(html).toMatch(start ? new RegExp(`\\{"?\\w{8}"?:["\`]${start}["\`]\\}`) : /\],\{\}\)/);
      expect(site.scripts().some((name) => name.startsWith("counter-"))).toBe(false);
    }),
  );
});

test("one that waits has its own file when it's big, with what it imports", async () => {
  const text = Array.from({ length: 1000 }, (_, i) => Math.sin(i).toString(36)).join("");
  const small = { "text.ts": 'export const text = "a";' };
  const big = { "text.ts": `export const text = "${text}";` };
  const hasFile = async (files: Record<string, string>, start?: string) => {
    const code = start ? waiting(start) : COUNTER;
    const site = await build({
      ...files,
      "counter.tsx": code
        .replace('"use client";', '"use client";\nimport { text } from "./text";')
        .replace("{label}", "{text}"),
      "app/page.tsx": use('label="a"'),
    });
    return site.scripts().some((name) => name.startsWith("counter-"));
  };
  await Promise.all([
    ...["use", "visible", "idle"].flatMap((start) => [
      hasFile(small, start).then((found) => expect(found, `small ${start}`).toBe(false)),
      hasFile(big, start).then((found) => expect(found, `big ${start}`).toBe(true)),
    ]),
    ...[undefined, "load"].map((start) =>
      hasFile(big, start).then((found) => expect(found, `big ${start}`).toBe(false)),
    ),
  ]);
});

test("one that starts right away is in the page's script with its libraries, unless they're huge", async () => {
  const hasFile = async (words: number, start?: string) => {
    const text = Array.from({ length: words }, (_, i) => Math.sin(i).toString(36)).join("");
    const site = await build({
      "node_modules/lib/package.json": `{ "name": "lib", "type": "module", "exports": "./index.js" }`,
      "node_modules/lib/index.js": `export const word = () => "${text}";\nexport const unused = () => "${"unused".repeat(9000)}";`,
      "counter.tsx": (start ? waiting(start) : COUNTER)
        .replace('"use client";', '"use client";\nimport { word } from "lib";')
        .replace("{label}", "{word()}"),
      "app/page.tsx": use('label="a"'),
    });
    return site.scripts().some((name) => name.startsWith("counter-"));
  };
  expect(
    await Promise.all([
      hasFile(10),
      hasFile(1000),
      hasFile(5000),
      hasFile(10, "idle"),
      hasFile(1000, "idle"),
      hasFile(5000, "load"),
    ]),
  ).toEqual([false, false, true, false, true, false]);
});

test("the build says when a start is ignored", async () => {
  const said: string[] = [];
  const logger = createLogger("silent");
  logger.warn = (text) => void said.push(text);
  await build(
    {
      "counter.tsx": waiting("visible"),
      "box.tsx": `"use client";
import { useState } from "react";
import { Counter } from "./counter";
export const Box = ({ children }) => <div onClick={useState()[1]}>{children}<Counter label="a" /></div>;`,
      "app/page.tsx": page("<Box />", 'import { Box } from "../box";'),
      "frame.tsx": COUNTER.replace("Counter", "Frame"),
      "later.tsx": waiting("visible", "Later"),
      "app/about/page.tsx": page(
        '<Frame><Later label="b" /></Frame>',
        'import { Frame } from "../../frame";import { Later } from "../../later";',
      ),
    },
    {},
    {},
    [{ name: "logger", config: () => ({ customLogger: logger }) }],
  );
  expect(said).toEqual([
    expect.stringMatching(
      /^ {2}counter\.tsx has hydrate = "visible", but starts with .*: box\.tsx\./,
    ),
  ]);
});

test("what keeps typed text and opens dialogs is only on sites that need it", async () => {
  const has = async (word: string, html: string, start?: string) => {
    const site = await build({
      "box.tsx": `"use client";
import { useState } from "react";
${start ? `export const hydrate = "${start}";` : ""}
export function Box() {
  const [on, set] = useState(false);
  return <div onClick={() => set(!on)}>${html}</div>;
}`,
      "app/page.tsx": page("<Box />", 'import { Box } from "../box";'),
    });
    return site.scripts().some((name) => site.read("assets/" + name).includes(word));
  };
  await Promise.all([
    ...[undefined, "load"].flatMap((start) => [
      has("defaultSelected", "<input />", start).then((found) => expect(found).toBe(true)),
      has("defaultSelected", "<b />", start).then((found) => expect(found).toBe(false)),
    ]),
    ...["commandFor", "commandfor"].map((name) =>
      has("commandForElement", `<button ${name}="a" />`).then((found) => expect(found).toBe(true)),
    ),
    has("commandForElement", "<b />").then((found) => expect(found).toBe(false)),
  ]);
});

test('a "use client" file that only calls useId is plain HTML', async () => {
  await Promise.all(
    [
      'import { useId } from "react";',
      'import * as React from "react";\nconst useId = React.useId;',
    ].map(async (imports) => {
      const site = await build({
        "field.tsx": `"use client";
${imports}
export function Field({ label }) {
  const id = useId();
  return <><label htmlFor={id}>{label}</label><input id={id} /></>;
}`,
        "app/page.tsx": page('<Field label="Name" />', 'import { Field } from "../field";'),
      });
      expect(site.scripts()).toEqual([]);
      expect(site.read("index.html")).toMatch(
        /<label for="([^"]+)">Name<\/label><input id="\1"\/?>/,
      );
    }),
  );
});

test("a budget counts client components that could be on the screen, not those that wait", async () => {
  const text = Array.from({ length: 3000 }, (_, i) => Math.sin(i).toString(36)).join("");
  const site = (start: string, budget: number) => {
    const code = start ? waiting(start) : COUNTER;
    return build(
      {
        "node_modules/big/package.json": `{ "name": "big", "type": "module", "exports": "./index.js" }`,
        "node_modules/big/index.js": `export const big = () => "${text}";`,
        "counter.tsx": code
          .replace('"use client";', '"use client";\nimport { big } from "big";')
          .replace("{label}", "{big()}"),
        "box.tsx": COUNTER.replace("Counter", "Box"),
        "app/page.tsx": use('label="a"'),
        "app/box/page.tsx": page('<Box label="b" />', 'import { Box } from "../../box";'),
      },
      { budget: { js: budget } },
    );
  };
  // Preact for the box is over 2 KB, and the library over 10.
  await Promise.all([
    expect(site("", 10)).rejects.toThrow(
      /JS\): \/ has \d{2}\.\d KB of JS, with its client components that have no hydrate\.$/,
    ),
    ...["use", "visible", "idle"].flatMap((start) => [
      site(start, 10),
      expect(site(start, 2)).rejects.toThrow(/JS\): \/box has \d\.\d KB of JS, with/),
    ]),
    build(
      { "counter.tsx": waiting("use"), "app/page.tsx": use('label="a"') },
      { budget: { js: 2 } },
    ),
  ]);
});

test("preact/compat does not leak into the shared runtime chunk", async () => {
  const site = await build({
    "counter.tsx": COUNTER,
    "portal.tsx": `"use client";
import { createPortal } from "react-dom";
import { useState } from "react";
export function Portal() { const [on] = useState(false); return on ? createPortal(<p />, document.body) : <span />; }`,
    "app/page.tsx": use('label="a"'),
    "app/portal/page.tsx": page("<Portal />", 'import { Portal } from "../../portal";'),
  });
  const runtimeFile = site.scripts().find((name) => name.startsWith("runtime-"))!;
  expect(site.read("assets/" + runtimeFile)).not.toContain("createPortal");
});

test("speculation rules exclude dynamic pages and prerender static ones", async () => {
  const site = await build(
    {
      "app/page.tsx": page('<a href="/about">About</a>'),
      "app/about/page.tsx": page("<p>About</p>"),
      "app/account/page.tsx": `import { cookies } from "next/headers";
export default async function Page() { return <p>{(await cookies()).size}</p>; }`,
    },
    { server: true },
  );
  const match = /<script type="speculationrules">(.*?)<\/script>/.exec(site.read("index.html"))!;
  const rules = JSON.parse(match[1]!) as {
    prefetch: { where: { and: unknown[] }; eagerness: string }[];
    prerender: { where: { and: unknown[] }; eagerness: string }[];
  };
  expect(rules.prefetch[0]!.where.and).toContainEqual({ not: { href_matches: "/account" } });
  expect(rules.prerender[0]!.eagerness).toBe("conservative");
});

test("revalidate without a server builds the page once", async () => {
  const site = await build({
    "app/page.tsx": `export const revalidate = 60;\n${page("<p>made</p>")}`,
  });
  expect(site.read("index.html")).toContain("<p>made</p>");
});

test("parallel routes fill their layout's slots, with default.tsx where they have no page", async () => {
  const site = await build({
    "app/layout.tsx": `export default ({ children }) => <html><body>{children}</body></html>;`,
    "app/page.tsx": page("<p>home</p>"),
    "app/shop/layout.tsx": `export default ({ children, team, stats }) => <main>{children}<aside>{team}</aside><nav>{stats}</nav></main>;`,
    "app/shop/page.tsx": page("<p>shop</p>"),
    "app/shop/[id]/page.tsx": `export const generateStaticParams = () => [{ id: "a" }];
export default async ({ params }) => <p>item {(await params).id}</p>;`,
    "app/shop/@team/page.tsx": page("<b>team</b>"),
    "app/shop/@team/[id]/page.tsx": `export default async ({ params }) => <b>team of {(await params).id}</b>;`,
    "app/shop/@team/default.tsx": page("<b>no team</b>"),
    "app/shop/@stats/layout.tsx": `export default ({ children }) => <i>{children}</i>;`,
    "app/shop/@stats/default.tsx": page("<s>no stats</s>"),
    "app/shop/@stats/settings/page.tsx": page("<s>settings stats</s>"),
    "app/shop/default.tsx": page("<p>shop default</p>"),
  });
  expect(site.read("shop.html")).toContain(
    "<main><p>shop</p><aside><b>team</b></aside><nav><i><s>no stats</s></i></nav></main>",
  );
  expect(site.read("shop/a.html")).toContain(
    "<main><p>item a</p><aside><b>team of a</b></aside><nav><i><s>no stats</s></i></nav></main>",
  );
  // Only @stats has /shop/settings: default.tsx beside the folders is the page.
  expect(site.read("shop/settings.html")).toContain("<p>shop default</p>");
  expect(site.read("shop/settings.html")).toContain(
    "<aside><b>no team</b></aside><nav><i><s>settings stats</s></i></nav>",
  );
});

test("a parallel route without a page or default.tsx stops the build", async () => {
  await expect(
    build({
      "app/layout.tsx": `export default ({ children }) => <html><body>{children}</body></html>;`,
      "app/page.tsx": page("<p />"),
      "app/about/page.tsx": page("<p />"),
      "app/@side/page.tsx": page("<p />"),
    }),
  ).rejects.toThrow("app/@side: no page for /about and no default.tsx.");
});

const DRAW = `import { ImageResponse } from "next/og";`;
test("generateImageMetadata and generateSitemaps make a file for each they list", async () => {
  const site = await build({
    "app/layout.tsx": `export default ({ children }) => <html><head /><body>{children}</body></html>;`,
    "app/page.tsx": page("<p />"),
    "app/icon.tsx": `${DRAW}
export const generateImageMetadata = () => [
  { id: "small", size: { width: 16, height: 16 } },
  { id: "big", size: { width: 64, height: 64 } },
];
export default async ({ id }) => new ImageResponse(<div>{await id}</div>, { width: 16, height: 16 });`,
    "app/shop/[slug]/page.tsx": `export const generateStaticParams = () => [{ slug: "a" }];
export default () => <p />;`,
    "app/shop/[slug]/opengraph-image.tsx": `${DRAW}
export const generateImageMetadata = ({ params }) => [{ id: 1, alt: "One of " + params.slug }, { id: 2 }];
export default async ({ params, id }) => new ImageResponse(<div>{(await params).slug}{await id}</div>, { width: 20, height: 20 });`,
    "app/sitemap.ts": `export const generateSitemaps = () => [{ id: 0 }, { id: 1 }];
export default async ({ id }) => [{ url: "https://a.com/" + (await id) }];`,
  });
  expect(site.has("icon/small.png") && site.has("icon/big.png")).toBe(true);
  expect(site.has("shop/a/opengraph-image/1.png") && site.has("shop/a/opengraph-image/2.png")).toBe(
    true,
  );
  expect(site.read("sitemap/1.xml")).toContain("<loc>https://a.com/1</loc>");
  expect(site.has("sitemap.xml")).toBe(false);
  const head = site.read("shop/a.html").split("</head>")[0]!;
  expect(head).toContain('<link rel="icon" href="/icon/small.png" sizes="16x16" type="image/png">');
  expect(head).toContain('<link rel="icon" href="/icon/big.png" sizes="64x64" type="image/png">');
  expect(head).toContain('<meta property="og:image" content="/shop/a/opengraph-image/1.png">');
  expect(head).toContain('content="One of a"');
  expect(head).toContain("/shop/a/opengraph-image/2.png");
});

test("global-not-found is the 404 page, without the layouts", async () => {
  const site = await build({
    "app/(a)/layout.tsx": `export default ({ children }) => <html><body>a{children}</body></html>;`,
    "app/(a)/page.tsx": page("<p />"),
    "app/global-not-found.tsx": page("<html><body>gone</body></html>"),
  });
  expect(site.read("404.html")).toContain("<body>gone</body>");
});

test("without not-found, the 404 page is Next.js's", async () => {
  const site = await build({ "app/page.tsx": page("<p />") });
  expect(site.read("404.html")).toContain('<html lang="en">');
  expect(site.read("404.html")).toContain("<h2>This page could not be found.</h2>");
  const bare = `export default ({ children }) => <html><body>{children}</body></html>;`;
  const grouped = await build({ "app/(a)/layout.tsx": bare, "app/(a)/page.tsx": page("<p />") });
  expect(grouped.read("404.html")).toContain("<h2>This page could not be found.</h2>");
});

test("a 404.html or /404 page of the site's own stays the 404 page", async () => {
  const kept = await build({ "app/page.tsx": page("<p />"), "public/404.html": "<p>mine</p>" });
  expect(kept.read("404.html")).toBe("<p>mine</p>");
  const routed = await build({
    "app/page.tsx": page("<p />"),
    "app/404/page.tsx": page("<p>mine</p>"),
  });
  expect(routed.read("404.html")).toContain("<p>mine</p>");
});

test("a route.ts that revalidates without a server is built once", async () => {
  const site = await build({
    "app/page.tsx": page("<p />"),
    "app/data.json/route.ts": `export const revalidate = 60;\nexport const GET = () => Response.json({ a: 1 });`,
  });
  expect(site.read("data.json")).toBe('{"a":1}');
});
