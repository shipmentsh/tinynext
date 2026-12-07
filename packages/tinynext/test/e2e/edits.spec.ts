import fs from "node:fs";
import path from "node:path";

import type { Page, TestInfo } from "@playwright/test";

import { expect, test } from "./base.ts";

const file = (info: TestInfo, name: string) =>
  path.join(info.project.metadata.root as string, name);

/** Written whole, as Vite could read a half. */
function write(info: TestInfo, name: string, text: string) {
  const to = file(info, name);
  const made = path.join(info.outputDir, "made");
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.mkdirSync(info.outputDir, { recursive: true });
  fs.writeFileSync(made, text);
  fs.renameSync(made, to);
}

function edit(info: TestInfo, name: string, from: string, to: string) {
  const text = fs.readFileSync(file(info, name), "utf8");
  expect(text).toContain(from);
  write(info, name, text.replace(from, to));
}

/** Whether the page has loaded again since. */
async function keeps(page: Page) {
  await page.evaluate(() => Object.assign(window, { kept: true }));
  return () => page.evaluate(() => "kept" in window);
}

/** Opens a page while files change. workerd sometimes never answers one that's asked for as its code is dropped. */
async function open(page: Page, path: string) {
  return (await page.goto(path, { timeout: 2000 }))!.status();
}

test.describe.configure({ mode: "serial" });

test("a client component keeps its state", async ({ page }, info) => {
  await page.goto("/pricing");
  const a = page.getByRole("button", { name: /^A/ });
  await expect(a).toHaveAttribute("data-on", "true");
  await a.click();
  const kept = await keeps(page);
  edit(info, "components/counter.tsx", "{label} {count}", "{label}: {count}");
  await expect(a).toHaveText("A: 4");
  expect(await kept()).toBe(true);
});

test("a client component in a .js file keeps its state", async ({ page }, info) => {
  test.skip(info.project.name !== "static edits");
  await page.goto("/js");
  await page.locator("input").fill("Ann");
  await expect(page.locator("output")).toHaveText("Hello Ann");
  const kept = await keeps(page);
  edit(info, "app/js/greeting.js", "Hello {name}", "Bye {name}");
  await expect(page.locator("output")).toHaveText("Bye Ann");
  expect(await kept()).toBe(true);
});

test("styles change in place", async ({ page }, info) => {
  await page.goto("/pricing");
  const a = page.getByRole("button", { name: /^A/ });
  await expect(a).toHaveCSS("color", "rgb(1, 2, 3)");
  await expect(page.locator("link[data-tinynext]")).toHaveCount(0);
  const kept = await keeps(page);
  edit(info, "components/counter.module.css", "rgb(1, 2, 3)", "rgb(7, 2, 3)");
  await expect(a).toHaveCSS("color", "rgb(7, 2, 3)");
  edit(info, "app/globals.css", "margin: 0", "margin: 3px");
  await expect(page.locator("body")).toHaveCSS("margin-top", "3px");
  expect(await kept()).toBe(true);
});

test("a server component reloads the page", async ({ page }, info) => {
  await page.goto("/about");
  await expect(page.locator("h1")).toHaveText("About");
  const name = fs.existsSync(file(info, "app/about/page.tsx"))
    ? "app/about/page.tsx"
    : "app/(group)/about/page.tsx";
  edit(info, name, "About", "Changed");
  await expect(page.locator("h1")).toHaveText("Changed");
});

test("MDX, fonts and images", async ({ page, errors }, info) => {
  await page.goto("/text");
  await expect(page.locator("h1")).toHaveText("Hello 2");
  edit(info, "app/text/page.mdx", "# Hello", "# Changed");
  await expect(page.locator("h1")).toHaveText("Changed 2");
  edit(info, "mdx-components.tsx", "big", "huge");
  await expect(page.locator("h1")).toHaveClass("huge");

  await page.goto("/media");
  const first = page.locator("#first");
  await expect(first).toHaveAttribute("width", "400");
  edit(info, "app/media/page.tsx", "width={400}", "");
  await expect(first).toHaveAttribute("width", "1000");
  if (info.project.name.startsWith("workers")) return;
  const script = page.locator("#script");
  await expect(script).toHaveCSS("font-family", /cursive$/);
  edit(info, "app/media/page.tsx", '["cursive"]', '["cursive", "serif"]');
  await expect(script).toHaveCSS("font-family", /cursive, serif$/);
  edit(info, "app/media/page.tsx", 'fallback: ["cursive"', "fallback: [String(1)");
  await expect(page.getByText(/options of a font have to be written out/).first()).toBeVisible();
  edit(info, "app/media/page.tsx", "[String(1)", '["cursive"');
  await expect(script).toHaveCSS("font-family", /cursive, serif$/);
  errors.length = 0;
});

test("routes come and go", async ({ page, errors }, info) => {
  const dir = file(info, "app/fresh/deep");
  write(
    info,
    "app/fresh/deep/page.tsx",
    "export default function Page() { return <h1>Fresh</h1>; }",
  );
  await expect(async () => {
    expect(await open(page, "/fresh/deep")).toBe(200);
    await expect(page.locator("h1")).toHaveText("Fresh", { timeout: 500 });
  }).toPass({ timeout: 10000 });
  write(info, "app/fresh/deep/icon.svg", '<svg xmlns="http://www.w3.org/2000/svg" />');
  await expect(async () => {
    await open(page, "/fresh/deep");
    const icon = page.locator('link[href="/fresh/deep/icon.svg"]');
    await expect(icon).toHaveCount(1, { timeout: 500 });
  }).toPass({ timeout: 10000 });
  expect((await page.request.get("/fresh/deep/icon.svg")).status()).toBe(200);
  fs.copyFileSync("test/sites/static/app/blog/opengraph-image.png", `${dir}/opengraph-image.png`);
  for (const alt of ["First", "Second"]) {
    write(info, "app/fresh/deep/opengraph-image.alt.txt", alt);
    await expect(async () => {
      await open(page, "/fresh/deep");
      const meta = page.locator('meta[property="og:image:alt"]');
      await expect(meta).toHaveAttribute("content", alt, { timeout: 500 });
    }).toPass({ timeout: 10000 });
  }
  fs.rmSync(dir, { recursive: true });
  await expect(async () => {
    expect(await open(page, "/fresh/deep")).toBe(404);
  }).toPass({ timeout: 10000 });
  // Until the watcher has seen the file go, the page fails.
  errors.length = 0;
});

test("errors show over the page", async ({ page, errors }, info) => {
  const broken = file(info, "app/broken");
  write(
    info,
    "app/broken/page.tsx",
    `import { Counter } from "../../components/counter";
export default function Page() { return <Counter label={() => "x"} />; }`,
  );
  await expect(async () => {
    expect(await open(page, "/broken")).toBe(500);
  }).toPass({ timeout: 10000 });
  await expect(page.locator("vite-error-overlay")).toContainText(
    '<Counter> is a client component and can\'t be sent a function in "label"',
  );
  edit(info, "app/broken/page.tsx", '{() => "x"}', '"fixed"');
  await expect(page.getByRole("button", { name: "fixed" })).toBeVisible();
  fs.rmSync(broken, { recursive: true });
  errors.length = 0;
});

test("a directive added to a file", async ({ page, errors }, info) => {
  test.skip(info.project.name !== "workers edits");
  const dir = file(info, "app/late");
  write(
    info,
    "app/late/actions.ts",
    `import { redirect } from "next/navigation";
export async function save() { redirect("/about"); }`,
  );
  write(
    info,
    "app/late/page.tsx",
    `import { save } from "./actions";
export default function Page() { return <form action={save}><button id="save">Save</button></form>; }`,
  );
  await expect(async () => {
    expect(await open(page, "/late")).toBe(500);
  }).toPass({ timeout: 10000 });
  edit(info, "app/late/actions.ts", "import", '"use server";\nimport');
  await expect(async () => {
    expect(await open(page, "/late")).toBe(200);
    await page.locator("#save").click();
    await expect(page).toHaveURL(/\/about$/, { timeout: 500 });
  }).toPass({ timeout: 10000 });
  fs.rmSync(dir, { recursive: true });
  errors.length = 0;
});

test("a site without Workers says what needs them", async ({ page, errors }, info) => {
  test.skip(info.project.name !== "static edits");
  const dir = file(info, "app/reads");
  write(
    info,
    "app/reads/page.tsx",
    `import { cookies } from "next/headers";
export default async function Page() { return <h1>{(await cookies()).size}</h1>; }`,
  );
  await expect(async () => {
    expect(await open(page, "/reads")).toBe(500);
  }).toPass({ timeout: 10000 });
  await expect(page.locator("vite-error-overlay")).toContainText("cookies() needs a server");
  fs.rmSync(dir, { recursive: true });
  errors.length = 0;
});
