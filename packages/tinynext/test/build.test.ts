import { afterAll, expect, test } from "vite-plus/test";

import { directiveOf } from "../src/plugin/sources.ts";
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
export const Counter = ({ label }) => <Link href="/">{label}</Link>;`,
    "app/page.tsx": use('label="a"'),
  });
  expect(site.scripts()).toEqual([]);
  expect(site.read("index.html")).toContain('<a href="/">a</a>');
});

test("text in a 'use client' file doesn't make it start in the browser", async () => {
  const site = await build({
    "counter.tsx": `"use client";
// Calls useState and setTimeout, in a comment.
export const Counter = ({ label }) => <p title="Our history">{label}: first class since Date.now()</p>;`,
    "app/page.tsx": use('label="a"'),
  });
  expect(site.scripts()).toEqual([]);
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

test.each([false, true])("client-only in client components, workers %s", async (workers) => {
  const site = await build(
    {
      ...BROWSER_LIB,
      "box.ts": 'import "client-only";\nexport { Box } from "lib";',
      "counter.tsx": COUNTER.replace(
        "import",
        'import "client-only";\nimport { Box } from "./box";\nimport',
      ).replace("{label}", "<Box />"),
      "app/page.tsx": use(""),
    },
    { workers },
  );
  expect(site.read("index.html")).toContain("box");
  expect(site.scripts()).not.toEqual([]);
});

test.each<[string, Record<string, string>, string, object?]>([
  [
    "a function prop",
    { "counter.tsx": COUNTER, "app/page.tsx": use("label={() => 1}") },
    '<Counter> is a client component and can\'t be sent a function in "label"',
  ],
  [
    "a prop that can't be sent",
    { "counter.tsx": COUNTER, "app/page.tsx": use("label={[new URL('http://a.b')]}") },
    "<Counter> is a client component and can't be sent",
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
    "a live part without Workers",
    {
      "app/page.tsx": `import { Suspense } from "react";
import { cookies } from "next/headers";
async function Part() { return <p>{(await cookies()).size}</p>; }
export default function Page() { return <Suspense fallback="…"><Part /></Suspense>; }`,
    },
    "cookies() needs a server",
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
    '"use cache"',
    { "app/page.tsx": `"use cache";\n${page("<p />")}` },
    'app/page.tsx: "use cache" isn\'t supported',
  ],
  [
    "revalidate",
    { "app/page.tsx": `export const revalidate = 60;\n${page("<p />")}` },
    "app/page.tsx: revalidate isn't supported",
  ],
  [
    "a status without Workers",
    {
      "app/page.tsx": page("<p />"),
      "app/gone/route.ts": `export const GET = () => new Response(null, { status: 410 });`,
    },
    "status 410 needs a server",
  ],
  [
    "a form's function in a server component",
    { "app/page.tsx": page("<form action={async () => {}} />") },
    "A form in a server component needs a server action",
  ],
  [
    "a button's function",
    { "app/page.tsx": page("<button formAction={async () => {}} />") },
    "A <button formAction> in a server component needs a server action.",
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
    { workers: true },
  ],
  [
    "an action that isn't async",
    {
      "actions.ts": `"use server";\nexport function save() {}`,
      "app/page.tsx": page("<form action={save} />", 'import { save } from "../actions";'),
    },
    "async",
    { workers: true },
  ],
  [
    "an error in a page",
    { "app/page.tsx": `export default function Page() { throw new Error("broke"); }` },
    "/ (app/page.tsx): Error: broke",
  ],
  [
    "next/amp",
    { "app/page.tsx": page("<Amp />", 'import Amp from "next/amp";') },
    "app/page.tsx imports next/amp, which tinynext doesn't have",
  ],
  [
    "next/headers in the browser",
    {
      "counter.tsx": COUNTER.replace(
        "import { useState }",
        'import { cookies } from "next/headers";\nimport { useState }',
      ).replace("useState(0)", "useState(() => typeof cookies)"),
      "app/page.tsx": use('label="a"'),
    },
    "counter.tsx runs in the browser, so it can't import next/headers",
  ],
  [
    "server-only in the browser",
    {
      "counter.tsx": COUNTER.replace("import", 'import "server-only";\nimport'),
      "app/page.tsx": use('label="a"'),
    },
    "counter.tsx imports server-only, and it's used in the browser",
  ],
  [
    "client-only on the server",
    {
      "browser.ts": 'import "client-only";\nexport const width = () => innerWidth;',
      "app/page.tsx": page("<p>{typeof width}</p>", 'import { width } from "../browser";'),
    },
    "browser.ts imports client-only, and it's used on the server",
  ],
  [
    "a package that's client-only on the server",
    { ...BROWSER_LIB, "app/page.tsx": page("<Box />", 'import { Box } from "lib";') },
    "node_modules/lib/index.js imports client-only, and it's used on the server",
  ],
  [
    "an async client component",
    {
      "counter.tsx": COUNTER.replace("export function", "export async function"),
      "app/page.tsx": use('label="a"'),
    },
    "is a client component, so it can't be async",
  ],
  [
    "a route without GET",
    { "app/page.tsx": page("<p />"), "app/a.json/route.ts": "export const x = 1;" },
    "exports no GET",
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
      "label={{ day: new Date(0), map: new Map([[1, new Set(['a'])]]), later: Promise.resolve(2) }}",
    ),
  });
  const sent = /<!--\$i0(.*?)-->/.exec(site.read("index.html"))![1]!;
  expect(JSON.parse(sent)[1].label).toEqual({
    day: { $t: "Date", $v: 0 },
    map: { $t: "Map", $v: [[1, { $t: "Set", $v: ["a"] }]] },
    later: { $t: "Promise", $v: 2 },
  });
  expect(site.scripts().some((name) => site.read("assets/" + name).includes("Date,"))).toBe(true);
});

const LIBRARY = {
  "node_modules/tabs/package.json": `{ "name": "tabs", "type": "module", "exports": "./index.js" }`,
  "node_modules/tabs/index.js": `"use client";
import { createContext, createElement as h, useContext, useState } from "react";
const Open = createContext(0);
export const Root = (props) => h(Open.Provider, { value: useState(0) }, props.children);
export const Tab = ({ n }) => h("button", { onClick: () => useContext(Open)[1](n) }, "tab ", n);
export default function One() { return h("i", { onClick() {} }, "one"); }`,
};

test.each([
  ["named", 'import { Root, Tab as T } from "tabs";', "<Root><T n={1} /></Root>"],
  ["namespace", 'import * as Tabs from "tabs";', "<Tabs.Root><Tabs.Tab n={1} /></Tabs.Root>"],
])("client components of a package: %s", async (_, imports, body) => {
  const site = await build({ ...LIBRARY, "app/page.tsx": page(body, imports) });
  const html = site.read("index.html");
  expect(html).toMatch(/<!--\$i0\[.*<!--\$n1\[.*<button>tab 1<\/button>/);
  expect(html).toContain('type="module"');
});

test("a package's default export, and what isn't used of it", async () => {
  const site = await build({
    ...LIBRARY,
    "app/page.tsx": page("<One />", 'import One from "tabs";'),
  });
  expect(site.read("index.html")).toContain("<i>one</i>");
  expect(site.scripts().some((name) => site.read("assets/" + name).includes("tab "))).toBe(false);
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
  expect(directiveOf("/* a */\n".repeat(60) + "code")).toBe(undefined);
  expect(directiveOf("/* a **/ // b\n'use strict'; \"use client\"")).toBe("client");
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

test("view transitions are the browser's own", async () => {
  const site = await build({
    "app/page.tsx": page(
      `<><ViewTransition name="hero 1" share="morph"><img style={{ width: 1 }} src="/a.png" /></ViewTransition>
<ViewTransition enter={{ default: "in" }} exit="out"><p>a</p></ViewTransition></>`,
      'import { ViewTransition } from "react";',
    ),
    "app/about/page.tsx": page(
      "<ViewTransition><p>b</p></ViewTransition>",
      'import { ViewTransition } from "react";',
    ),
    "app/plain/page.tsx": page("<p suppressHydrationWarning>c</p>"),
  });
  const html = site.read("index.html");
  expect(html).toContain("<style>@view-transition{navigation:auto}</style>");
  expect(html).toContain(
    '<img style="view-transition-name:hero\\20 1;view-transition-class:morph;width:1px;" src="/a.png"/>',
  );
  expect(html).toMatch(
    /<p style="view-transition-name:\\2f -\d;view-transition-class:in out;">a<\/p>/,
  );
  expect(html).not.toContain("<!--");
  expect(site.read("about.html")).toContain("<p>b</p>");
  expect(site.read("about.html")).toContain("@view-transition");
  expect(site.read("plain.html")).not.toContain("@view-transition");
  expect(site.read("plain.html")).toContain("<p>c</p>");
  expect(site.scripts()).toEqual([]);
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

test("what's chosen in a select, and a first deferred value", async () => {
  const site = await build({
    "value.tsx": `"use client";
import { cacheSignal, useDeferredValue } from "react";
export function Value() {
  return <p>{useDeferredValue("later", "now")}{String(cacheSignal())}</p>;
}`,
    "app/page.tsx": `import { Value } from "../value";
const options = ["a", "b", 3].map((one) => <option key={one}>{one}</option>);
export default () => (
  <main>
    <select defaultValue="b">{options}</select>
    <select defaultValue={3}>{options}</select>
    <select multiple defaultValue={["a", "b"]}>{options}</select>
    <select>{options}</select>
    <Value />
  </main>
);`,
  });
  const html = site.read("index.html");
  const chosen = html.match(/<select.*?<\/select>/g)!.map((one) => one.match(/ selected>\w/g));
  expect(chosen).toEqual([[" selected>b"], [" selected>3"], [" selected>a", " selected>b"], null]);
  expect(html).toContain("<p>nownull</p>");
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

test("instrumentation-client runs on every page", async () => {
  const site = await build({
    "counter.tsx": COUNTER,
    "package.json": "{}",
    "instrumentation-client.ts": `document.title = "instrumented";`,
    "app/page.tsx": use('label="a"'),
    "app/about/page.tsx": page("<p />"),
  });
  const has = (name: string) => {
    const html = site.read(name);
    const files = [...html.matchAll(/assets\/[\w-]+\.js/g)].map(([file]) => site.read(file));
    return [html, ...files].some((text) => text.includes("instrumented"));
  };
  expect(has("about.html")).toBe(true);
  expect(has("index.html")).toBe(true);
  expect(site.read("about.html")).not.toContain("/runtime-");
});

test("metadata files: numbered, nested and with a text for images", async () => {
  const site = await build({
    "app/page.tsx": page("<p />"),
    "app/icon1.png": "1",
    "app/icon2.png": "2",
    "app/docs/icon.svg": "<svg />",
    "app/docs/opengraph-image.png": "3",
    "app/docs/opengraph-image.alt.txt": "A card",
    "app/docs/page.tsx": page("<p />"),
  });
  const icons = (name: string) => site.read(name).match(/<link rel="icon"/g);
  expect(icons("index.html")).toHaveLength(2);
  expect(site.read("docs.html")).toMatch(/<link rel="icon" href="\/docs\/icon[^>]*svg/);
  expect(site.read("docs.html")).toContain('<meta property="og:image:alt" content="A card">');
});

test("the metadata Next.js has", async () => {
  const site = await build({
    "app/layout.tsx": `export const metadata = { title: { template: "%s | S", default: "S" }, openGraph: { images: "/a.png" } };
export default ({ children }) => <html><body>{children}</body></html>;`,
    "app/page.tsx": `export async function generateMetadata(_, parent) {
  const { openGraph } = await parent;
  return {
    title: "Home",
    openGraph: { images: [...openGraph.images, "/b.png"] },
    appleWebApp: { title: "App", capable: true },
    itunes: { appId: "1" },
    facebook: { appId: "2" },
    verification: { google: "g" },
    formatDetection: { telephone: false },
    category: "news",
  };
}
export default () => <p />;`,
  });
  const html = site.read("index.html");
  for (const one of ["/a.png", "/b.png"])
    expect(html).toContain(`<meta property="og:image" content="${one}">`);
  expect(html).toContain('<meta name="apple-mobile-web-app-title" content="App">');
  expect(html).toContain('<meta name="apple-itunes-app" content="app-id=1">');
  expect(html).toContain('<meta property="fb:app_id" content="2">');
  expect(html).toContain('<meta name="google-site-verification" content="g">');
  expect(html).toContain('<meta name="format-detection" content="telephone=no">');
  expect(html).toContain('<meta name="category" content="news">');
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

test("params with any characters", async () => {
  const site = await build({
    "app/page.tsx": page('<a href="/c++">x</a>'),
    "app/[slug]/page.tsx": `export const generateStaticParams = () => [{ slug: "c++" }, { slug: "a:b é%" }];
export default async function Page({ params }) { return <p>{(await params).slug}</p>; }`,
  });
  expect(site.read("c++.html")).toContain("<p>c++</p>");
  expect(site.read("a:b é%.html")).toContain("<p>a:b é%</p>");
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

test("JSX in .js files", async () => {
  const code = COUNTER.replace("<button", "<input onChange={() => {}} /><button");
  const site = async (type: string) => {
    const made = await build({
      [`counter.${type}`]: code.replace(/return (.*);/, "return <>$1</>;"),
      [`app/about/page.${type}`]: page("<p>About</p>"),
      [`app/page.${type}`]: use('label="a"'),
    });
    expect(made.read("about.html")).toContain("<p>About</p>");
    const scripts = made.scripts().map((name) => made.read("assets/" + name));
    // An id is from the file's path, and so is the name of the page's script.
    return scripts.map((text) =>
      text.replace(/"?\w{8}"?(?=:a}\);$)/, "id").replace(/rest-\w{8}-[\w-]{8}/, "rest"),
    );
  };
  expect(await site("js")).toEqual(await site("tsx"));
});

/** The rest of a page's script, which the page fetches when it's time. */
const scriptOf = (site: Awaited<ReturnType<typeof build>>) =>
  site.read("assets/" + site.scripts().find((name) => name.startsWith("rest-")));

test("a client component with a library is fetched on its own", async () => {
  const library = {
    "node_modules/big/package.json": `{ "name": "big", "type": "module", "exports": "./index.js" }`,
    "node_modules/big/index.js": `export const big = () => "${"a big library ".repeat(99)}";`,
    "counter.tsx": COUNTER.replace(
      '"use client";',
      '"use client";\nimport { big } from "big";',
    ).replace("{label}", "{big()}"),
    "box.tsx": COUNTER.replace("Counter", "Box"),
  };
  const alone = await build({ ...library, "app/page.tsx": use('label="a"') });
  expect(scriptOf(alone)).toMatch(/import\(.\.\/counter-/);
  const inside = await build({
    ...library,
    "app/page.tsx": page(
      "<Box><Counter /></Box>",
      'import { Counter } from "../counter";\nimport { Box } from "../box";',
    ),
  });
  expect(scriptOf(inside)).toMatch(/import\(.\.\/counter-/);
  const onRequest = await build(
    {
      ...library,
      "app/page.tsx": `export const dynamic = "force-dynamic";\n${use('label="a"')}`,
    },
    { workers: true },
  );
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
  const site = await build(reads("force-static"));
  expect(site.read("index.html")).toContain('<p id="read">0 null 0</p>');
  await expect(build(reads("error"), { workers: true })).rejects.toThrow(
    'can\'t be read with dynamic = "error"',
  );
});

test("a page that caught what it read isn't built", async () => {
  const site = await build(
    {
      "app/page.tsx": `import { cookies } from "next/headers";
export default async function Page() { try { await cookies(); } catch {} return <p>guest</p>; }`,
      "app/forced/page.tsx": `export const dynamic = "force-dynamic";\n${page("<p />")}`,
      "app/about/page.tsx": page("<p />"),
    },
    { workers: true },
  );
  expect(site.has("index.html")).toBe(false);
  expect(site.has("forced.html")).toBe(false);
  expect(site.has("about.html")).toBe(true);
});

test("a component that caught what it read is no part of a built page", async () => {
  const built = async (menu: string, cart = "await getUser()", given = "null") => {
    const site = await build(
      {
        "user.ts": `import { cookies, headers } from "next/headers";
import { cache } from "react";
export const getUser = async () => (await cookies()).get("user")?.value;
export const cached = cache(getUser);
export const caught = cache(async () => { try { return await getUser(); } catch { return null; } });
export const both = () => Promise.all([cookies(), headers()]);`,
        "app/page.tsx": `import { Suspense } from "react";
import * as user from "../user";
const { getUser, cached, caught, both } = user;
async function Menu({ given }) { return <b>{${menu}}</b>; }
async function Cart({ given }) { ${cart}; return <i>cart</i>; }
export default function Page() {
  return <main><Suspense fallback="…"><Cart given={${given}} /></Suspense><Menu /></main>;
}`,
      },
      { workers: true },
    );
    return site.has("index.html");
  };
  expect(await built('"menu"')).toBe(true);
  expect(await built('"menu"', "await both()")).toBe(true);
  expect(await built('"menu"', "await given", "getUser()")).toBe(true);
  expect(await built('"menu"', "await cached()")).toBe(true);
  expect(await built("await getUser().catch(() => null)")).toBe(false);
  expect(await built("await cached().catch(() => null)", "await cached()")).toBe(false);
  expect(await built("await caught()", "await caught(); await getUser()")).toBe(false);
});

test("a Workers site with nothing for a server gets no Worker", async () => {
  const site = await build({ "app/page.tsx": page("<h1>Hi</h1>") }, { workers: true });
  expect(site.read("index.html")).toContain("<h1>Hi</h1>");
  expect(site.hasWorker).toBe(false);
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

test("a Workers site with a page for each request gets one", async () => {
  const site = await build(
    {
      "app/page.tsx": page("<h1>Hi</h1>"),
      "app/now/page.tsx": `import { cookies } from "next/headers";
export default async function Page() { return <p>{(await cookies()).size}</p>; }`,
    },
    { workers: true },
  );
  expect(site.has("index.html")).toBe(true);
  expect(site.has("now.html")).toBe(false);
  expect(site.hasWorker).toBe(true);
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
  expect(assets.runWorkerFirst).toEqual(["!/api/docs", "/*", "!/assets/*", "!/"]);
});

test("every path on request", async () => {
  const site = await build(
    {
      "public/words.txt": "words",
      "app/[[...path]]/page.tsx": `import { cookies } from "next/headers";
export default async function Page() { return <p>{(await cookies()).size}</p>; }`,
    },
    { workers: true },
  );
  const { assets } = JSON.parse(site.config()) as { assets: { runWorkerFirst: string[] } };
  expect(assets.runWorkerFirst).toEqual(["/*", "!/assets/*", "!/words.txt"]);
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

test.each([false, true])("build.target and build.assetsDir (workers: %s)", async (workers) => {
  const site = await build(
    {
      "counter.tsx": COUNTER,
      "app/a.css": ".a { inset-inline: 1px }",
      "app/page.tsx": page(
        '<Counter label="a" />',
        'import "./a.css";import { Counter } from "../counter";',
      ),
    },
    { workers },
    { target: "safari14", assetsDir: "files" },
  );
  expect(site.read("index.html")).toContain(".a{left:1px;right:1px}");
  expect(site.read("index.html")).toContain('href="/files/');
  expect(site.read("_headers")).toContain("/files/*");
});

const waiting = (start: string, name = "Counter") =>
  COUNTER.replace("Counter", name).replace(
    '"use client";',
    `"use client";\nexport const hydrate = "${start}";`,
  );

test("a page loads no Preact with itself", async () => {
  for (const start of [undefined, "use", "visible", "idle"]) {
    const code = start ? waiting(start) : COUNTER;
    const site = await build({ "counter.tsx": code, "app/page.tsx": use('label="a"') });
    const html = site.read("index.html");
    expect(
      [...html.matchAll(/modulepreload" href="\/assets\/([a-z]+)-/g)].map(([, name]) => name),
    ).toEqual(["wake"]);
    expect(html).toMatch(/\(\["\/assets\/rest-\w+-[\w-]+\.js","\/assets\/runtime-/);
    expect(html).toMatch(start ? new RegExp(`\\{"?\\w{8}"?:["\`]${start}["\`]\\}`) : /\],\{\}\)/);
    expect(site.scripts().some((name) => name.startsWith("counter-"))).toBe(false);
  }
});

test("a page with a client component that starts with it has the small ones that wait", async () => {
  const site = await build({
    "counter.tsx": waiting("load"),
    "box.tsx": waiting("use", "Box"),
    "app/page.tsx": page(
      '<><Counter label="a" /><Box label="b" /></>',
      'import { Counter } from "../counter";\nimport { Box } from "../box";',
    ),
  });
  const html = site.read("index.html");
  expect(html).toContain('href="/assets/runtime-');
  expect(html).toMatch(/"?\w{8}"?:[`"]use[`"]/);
  expect(html).toMatch(/"?\w{8}"?:[`"]load[`"]/);
  expect(site.scripts().some((name) => /^(counter|box|rest)-/.test(name))).toBe(false);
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
  for (const start of ["use", "visible", "idle"]) {
    expect(await hasFile(small, start)).toBe(false);
    expect(await hasFile(big, start)).toBe(true);
  }
  for (const start of [undefined, "load"]) expect(await hasFile(big, start)).toBe(false);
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
  for (const start of [undefined, "load"]) {
    expect(await has("defaultSelected", "<input />", start)).toBe(true);
    expect(await has("defaultSelected", "<b />", start)).toBe(false);
  }
  for (const name of ["commandFor", "commandfor"])
    expect(await has("commandForElement", `<button ${name}="a" />`)).toBe(true);
  expect(await has("commandForElement", "<b />")).toBe(false);
});

test("hydrate is one of four strings", async () => {
  await expect(
    build({ "counter.tsx": waiting("soon"), "app/page.tsx": use('label="a"') }),
  ).rejects.toThrow('counter.tsx: hydrate is "use", "visible", "idle" or "load".');
});

test('a "use client" file that only calls useId is plain HTML', async () => {
  for (const imports of [
    'import { useId } from "react";',
    'import * as React from "react";\nconst useId = React.useId;',
  ]) {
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
    expect(site.read("index.html")).toMatch(/<label for="([^"]+)">Name<\/label><input id="\1"\/?>/);
  }
});

test("a budget fails the build when a page loads more", async () => {
  const files = { "counter.tsx": waiting("load"), "app/page.tsx": use('label="a"') };
  await expect(build(files, { budget: { js: 2 } })).rejects.toThrow(
    /Over the budget \(2 KB of JS\): \/ has \d+\.\d KB of JS\./,
  );
  await build(files, { budget: { js: 50, css: 50 } });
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
  await expect(site("", 10)).rejects.toThrow(
    /JS\): \/ has \d{2}\.\d KB of JS, with its client components that have no hydrate\.$/,
  );
  for (const start of ["use", "visible", "idle"]) {
    await site(start, 10);
    await expect(site(start, 2)).rejects.toThrow(/JS\): \/box has \d\.\d KB of JS, with/);
  }
  await build(
    { "counter.tsx": waiting("use"), "app/page.tsx": use('label="a"') },
    { budget: { js: 2 } },
  );
});

test("only client components render a part of a client export, as in Next.js", async () => {
  const tabs = `"use client";
function Root({ children }) { return <div>{children}</div>; }
function Trigger({ label }) { return <button onClick={() => {}}>{label}</button>; }
function Close({ label }) { return <button onClick={() => {}}>{label}</button>; }
export const Tabs = { Root, Trigger };
export const Dialog = Object.assign(Root, { Close });`;
  for (const [used, part] of [
    ["<Tabs.Trigger label='t' />", "Tabs.Trigger"],
    ["<Dialog><Dialog.Close label='d' /></Dialog>", "Dialog.Close"],
  ] as const)
    await expect(
      build({
        "tabs.tsx": tabs,
        "app/page.tsx": page(used, 'import { Dialog, Tabs } from "../tabs";'),
      }),
    ).rejects.toThrow(`Cannot access ${part} on the server. You cannot dot into a client module`);
  const site = await build({
    "tabs.tsx": tabs,
    "menu.tsx": `"use client";
import { Dialog, Tabs } from "./tabs";
export const Menu = () => <Dialog><Tabs.Trigger label="t" /><Dialog.Close label="c" /></Dialog>;`,
    "app/page.tsx": page("<Menu />", 'import { Menu } from "../menu";'),
  });
  expect(site.read("index.html")).toContain("<button>t</button><button>c</button>");
});

test("null-prototype objects and special numbers cross to client components, circular refs throw", async () => {
  const site = await build({
    "counter.tsx": COUNTER.replace("{label}", ""),
    "app/page.tsx": `import { Counter } from "../counter";
const data = Object.assign(Object.create(null), { ok: true, n: NaN, inf: Infinity, neg: -0 });
export default function Page() { return <Counter label={data} />; }`,
  });
  const sent = /<!--\$i0(.*?)-->/.exec(site.read("index.html"))![1]!;
  expect(JSON.parse(sent)[1].label).toEqual({
    ok: true,
    n: { $t: "Number", $v: "NaN" },
    inf: { $t: "Number", $v: "Infinity" },
    neg: { $t: "Number", $v: "-0" },
  });
  await expect(
    build({
      "counter.tsx": COUNTER.replace("{label}", ""),
      "app/page.tsx": `import { Counter } from "../counter";
const loop: Record<string, unknown> = {};
loop.self = loop;
export default function Page() { return <Counter label={loop} />; }`,
    }),
  ).rejects.toThrow("circular reference");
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
    { workers: true },
  );
  const match = /<script type="speculationrules">(.*?)<\/script>/.exec(site.read("index.html"))!;
  const rules = JSON.parse(match[1]!) as {
    prefetch: { where: { and: unknown[] }; eagerness: string }[];
    prerender: { where: { and: unknown[] }; eagerness: string }[];
  };
  expect(rules.prefetch[0]!.where.and).toContainEqual({ not: { href_matches: "/account" } });
  expect(rules.prerender[0]!.eagerness).toBe("conservative");
});

test("client-only CSS is kept in the client output", async () => {
  const site = await build({
    "node_modules/browser-ui/package.json": JSON.stringify({
      name: "browser-ui",
      type: "module",
      exports: { ".": { tinynext: "./server.js", default: "./browser.js" } },
    }),
    "node_modules/browser-ui/only.css": `.only-client-marker { color: purple; }`,
    "node_modules/browser-ui/server.js": `export const Widget = () => null;`,
    "node_modules/browser-ui/browser.js": `import "./only.css";\nexport const Widget = () => "browser";`,
    "host.tsx": `"use client";
import { useState } from "react";
import { Widget } from "browser-ui";
export function Host() { const [n] = useState(0); return <div>{n}<Widget /></div>; }`,
    "app/page.tsx": page("<Host />", 'import { Host } from "../host";'),
  });
  const cssFiles = site.files().filter((name) => name.endsWith(".css"));
  expect(cssFiles.some((file) => site.read(file).includes("only-client-marker"))).toBe(true);
});
