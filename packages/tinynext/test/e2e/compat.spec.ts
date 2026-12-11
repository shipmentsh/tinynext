import { expect, test } from "./base.ts";

test("a React UI library", async ({ page }) => {
  await page.goto("/");
  // Its script is fetched on its own.
  await expect(async () => {
    await page.locator("#question").click();
    await expect(page.getByText("Answer")).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.locator("#question").click();
  await expect(page.getByText("Answer")).toBeHidden();
  await page.locator("#open").click();
  await expect(page.locator("#popup")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#popup")).toBeHidden();
  await expect(page.locator("#open")).toBeFocused();
});

test("a library's parts start without scrolling, what's on the screen first", async ({
  page,
  dev,
}) => {
  await page.goto("/parts");
  await expect(page.locator("html")).toHaveAttribute(
    "data-dialogs",
    dev ? " below above last" : " above below last",
  );
  await page.locator("#last").dispatchEvent("click");
  await expect(page.locator("#last-popup")).toHaveText("last");
});

test(
  "a click before a part starts, and a script that fails once",
  { tag: "@build" },
  async ({ page, errors }) => {
    let asked = 0;
    await page.route(/\/dialog-/, async (route) => {
      if (!asked++) return route.abort();
      await page.locator("#above").click();
      await page.locator("#last-native").click();
      await route.continue();
    });
    await page.goto("/parts");
    await expect(page.locator("#above-popup")).toHaveText("above");
    // Those used start before the one waiting its turn.
    await expect(page.locator("html")).toHaveAttribute(
      "data-dialogs",
      /^ (above last|last above) below$/,
    );
    await expect(page.locator("#last-popover")).toBeVisible();
    expect(errors.splice(0)).toEqual([expect.stringContaining("ERR_FAILED")]);
  },
);

test("an element from a server component, with props a client component adds", async ({
  page,
  request,
}) => {
  const html = await (await request.get("/render")).text();
  await page.goto("/render");
  for (const name of ["element", "server", "client"]) {
    expect(html).toMatch(
      new RegExp(`<button [^>]*id="${name}"[^>]* aria-expanded="false"[^>]* class="own added"`),
    );
    const trigger = page.locator(`#${name}`);
    const popup = page.locator(`#${name}-popup`);
    await expect(trigger).toHaveText(`open ${name}`);
    await expect(async () => {
      await trigger.click();
      await expect(popup).toBeVisible({ timeout: 500 });
    }).toPass();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(trigger).toHaveClass("own added");
    await expect(page.locator(`#${name}-close`)).toHaveText("close");
    await page.locator(`#${name}-close`).dispatchEvent("click");
    await expect(popup).toBeHidden();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  }
});

test("a UI library's parts in a server component", async ({ page }) => {
  await page.goto("/straight");
  for (const [id, text] of [
    ["question", "Answer"],
    ["more", "Rest"],
  ])
    await expect(async () => {
      await page.locator(`#${id}`).click();
      await expect(page.getByText(text!)).toBeVisible({ timeout: 500 });
    }).toPass();
  await expect(page.locator("#badge")).toHaveText("badge");
});

test("what only preact/compat has", async ({ page }) => {
  await page.goto("/uses");
  await expect(page.locator("#portal")).toHaveText("portal");
  await expect(page.locator("#chosen")).toHaveValue("two");
  await page.locator("#input").pressSequentially("ab");
  await expect(page.locator("#text")).toHaveText("ab");
  await page.locator("#store").click();
  await expect(page.locator("#store")).toHaveText("1");
  await expect(page.locator("#store")).toHaveCSS("width", "81px");
  await expect(page.locator("#input")).toBeFocused();
  await page.locator("#early").click();
  await expect(page.locator("#early")).toHaveText("2");
  await page.locator("#lazy").click();
  await expect(page.locator("#lazy")).toHaveText("lazy true");
});

test("instrumentation-client", async ({ page }) => {
  for (const path of ["/", "/about"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("data-started", "yes");
  }
});
