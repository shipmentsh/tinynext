import type { Locator, Page } from "@playwright/test";

import { expect, test, watchElements } from "./base.ts";

test("a page with no client component has no JavaScript", async ({ page, dev }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText("Home");
  await expect(page.locator("#slow")).toHaveText("built");
  await expect(page.locator("#env")).toHaveText("hello from .env");
  const logo = page.locator("#logo");
  expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  if (dev) return;
  expect(await page.locator("script:not([type=speculationrules])").count()).toBe(0);
  expect(await logo.getAttribute("src")).toMatch(/^\/assets\/logo-.+\.svg$/);
});

test("fonts", async ({ page, request, dev }) => {
  await page.goto("/media");
  const used = () =>
    page.evaluate(() => {
      const loaded = [...document.fonts].filter(({ status }) => status === "loaded");
      const names = loaded.map(({ family }) => family.replace(/_\w+/, ""));
      return [...new Set(names)].filter((name) => !/Fallback/.test(name)).sort();
    });
  await expect.poll(used).toEqual(["Inter", "Source Serif 4", "script"]);
  const css = (id: string, name: string) =>
    page.locator(id).evaluate((node, name) => getComputedStyle(node).getPropertyValue(name), name);
  expect(await css("#inter", "font-family")).toBe('Inter, "Inter Fallback"');
  expect(await css("#script", "font-family")).toMatch(
    /^script_\w+, "script_\w+ Fallback", cursive$/,
  );
  expect(await css("h1", "font-weight")).toBe("600");
  expect(await css("h1", "font-style")).toBe("italic");
  const preloads = page.locator("link[rel=preload][as=font]");
  await expect(preloads).toHaveCount(dev ? 0 : 3);
  for (const font of await preloads.all())
    expect((await request.get((await font.getAttribute("href"))!)).ok()).toBe(true);
  await page.goto("/about");
  await expect(preloads).toHaveCount(0);
});

const loaded = (image: Locator) =>
  expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);

test("images", async ({ page, dev }) => {
  const changed = await watchElements(page);
  await page.goto("/media");
  for (const id of ["#first", "#public", "#fill", "#island"]) await loaded(page.locator(id));
  await expect(page.locator("#loaded")).toHaveText("loaded 1");
  for (const id of ["#first", "#island"])
    await expect(page.locator(id)).toHaveCSS("background-image", "none");
  expect(await changed()).toBe(0);
  await expect(page.locator("#first")).toHaveAttribute("height", "300");
  await page.locator("#dialog").click();
  await loaded(page.locator("#unseen"));
  await expect(page.locator("#unseen")).toHaveCSS("background-image", "none");
  await page.locator("#more").click();
  for (const id of ["#later", "#later-public"]) await loaded(page.locator(id));
  if (dev) return;
  const src = (id: string) => page.locator(id).evaluate((img: HTMLImageElement) => img.currentSrc);
  expect(await src("#first")).toMatch(/\/assets\/photo-[\w-]+\.640\.webp$/);
  expect(await src("#public")).toMatch(/\/assets\/photo-\w+\.384\.webp$/);
  // Chrome may reuse the larger one #first loaded.
  expect(await src("#fill")).toMatch(/\/assets\/photo-[\w-]+\.(256|640)\.webp$/);
  expect(await src("#later")).toMatch(/\/assets\/photo-[\w-]+\.48\.webp$/);
  expect(await src("#later-public")).toMatch(/\/photo\.jpg$/);
  await expect(page.locator("link[rel=preload][as=image]")).toHaveCount(1);
});

test("a social card", async ({ page, request }) => {
  await page.goto("/media");
  const card = page.locator('meta[property="og:image"]');
  await expect(card).toHaveAttribute("content", "https://example.com/media/opengraph-image.png");
  await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute("content", "A card");
  const response = await request.get("/media/opengraph-image.png");
  expect(response.headers()["content-type"]).toBe("image/png");
  // Its width, in a PNG's header.
  expect((await response.body()).readUInt32BE(16)).toBe(600);
});

test("MDX", async ({ page }) => {
  await page.goto("/text");
  await expect(page).toHaveTitle("Text | Site");
  await expect(page.locator("h1.big")).toHaveText("Hello 2");
  await expect(page.locator("td").last()).toHaveText("2");
  await page.locator("#more").click();
  await expect(page.locator("#later")).toBeVisible();
});

test("metadata", async ({ page, request }) => {
  await page.goto("/pricing");
  await expect(page).toHaveTitle("Pricing | Site");
  const meta = (name: string) => page.locator(`meta[name="${name}"], meta[property="${name}"]`);
  await expect(meta("description")).toHaveAttribute("content", 'A "test" site');
  await expect(meta("theme-color")).toHaveAttribute("content", "#fff");
  await expect(meta("og:image")).toHaveAttribute("content", "https://example.com/card.png");
  await expect(page.locator("link[rel=icon]")).toHaveAttribute("href", "/icon.svg");
  expect((await request.get("/icon.svg")).headers()["content-type"]).toContain("svg");

  await page.goto("/blog/one");
  await expect(page).toHaveTitle("One | Site");
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
    "href",
    "https://example.com/blog",
  );
  await expect(meta("og:image")).toHaveAttribute(
    "content",
    "https://example.com/blog/opengraph-image.png",
  );
  await page.goto("/");
  await expect(page).toHaveTitle("Site");

  const text = async (path: string) => {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    return response.text();
  };
  expect(await text("/sitemap.xml")).toContain("<loc>https://example.com/</loc>");
  expect(await text("/robots.txt")).toContain("User-Agent: *\nAllow: /");
  expect(JSON.parse(await text("/manifest.webmanifest"))).toEqual({ name: "Site", start_url: "/" });
  expect(await text("/rss.xml")).toBe("<rss/>");
});

test("routes", async ({ page, dev }) => {
  const heading = async (path: string, text: string) => {
    const response = await page.goto(path);
    expect(response!.status(), path).toBe(200);
    await expect(page.locator("h1")).toHaveText(text);
  };
  const missing = async (path: string) => {
    const response = await page.goto(path);
    expect(response!.status(), path).toBe(404);
    if (dev) await expect(page.locator("h1")).toHaveText("Nothing here");
  };
  await heading("/docs", "docs home");
  await heading("/docs/a", "docs a");
  await heading("/docs/a/b", "docs a > b");
  await heading("/blog/caf%C3%A9%20au%20lait", "Café");
  await heading("/en/hi", "hi en");
  await heading("/fr/hi", "hi fr");
  await heading("/about", "About");
  await heading("/about?x=1", "About");
  await missing("/de/hi");
  await missing("/blog/gone");
  await missing("/blog/other");
  await missing("/nope");
  await page.goto("/old");
  await expect(page).toHaveURL(/\/pricing\?from=old&x=1$/);
});

test("client components hydrate in place", async ({ page, dev }) => {
  const changed = await watchElements(page);
  await page.goto("/pricing");
  const a = page.getByRole("button", { name: /^A/ });
  await expect(a).toHaveAttribute("data-on", "true");
  await expect(a).toHaveCSS("padding", "10px");
  await expect(a).toHaveCSS("color", "rgb(1, 2, 3)");
  if (!dev) expect(await changed()).toBe(0);
  const ids = await page.locator("[data-on]").evaluateAll((all) => all.map((one) => one.id));
  expect(new Set(ids).size).toBe(3);
  await a.click();
  await expect(a).toHaveText("A 4");
  await expect(page.getByRole("button", { name: /^B/ })).toHaveText("B 0");

  // A provider around server HTML reaches the components in it.
  await page.locator("#theme").click();
  await expect(page.locator(".themed")).toHaveText("dark");
  const inside = page.getByRole("button", { name: /^inside/ });
  await inside.click();
  await expect(inside).toHaveText("inside 1");
  await expect(page.locator("section h2")).toHaveText("Server");

  // Children that weren't on the page yet.
  await page.locator("#dialog").click();
  await expect(page.locator("#dialog-body p")).toContainText("secret");
  const within = page.getByRole("button", { name: /^in dialog/ });
  await within.click();
  await expect(within).toHaveText("in dialog 1");
  await expect(page.locator("#close em")).toHaveText("Close");
  await page.locator("#close").click();
  await expect(page.locator("#dialog-body")).toHaveCount(0);
  await page.locator("#dialog").click();
  await expect(page.locator("#dialog-body p")).toContainText("secret");

  // JSX inside an object, and a component between table rows.
  await page.locator("#features").click();
  await expect(page.locator("#features em")).toHaveText("popular");
  await page.locator("#row").click();
  await expect(page.locator("tbody > tr #row")).toHaveText("on");
});

test("components in the 404 page", async ({ page }) => {
  await page.goto("/404");
  const counter = page.getByRole("button", { name: /^404/ });
  await expect(counter).toHaveAttribute("data-on", "true");
  await counter.click();
  await expect(counter).toHaveText("404 1");
});

test("navigation hooks, params and events", async ({ page }) => {
  await page.goto("/blog/one?q=first");
  const path = page.locator("#path");
  await expect(path).toHaveText("/blog/one first one");
  await page.locator("#state").click();
  await expect(path).toHaveText("/blog/one new one");

  // What React does differently, rewritten for Preact core.
  await page.locator("#text").pressSequentially("ab");
  await expect(page.locator("#typed")).toHaveText("ab");
  await expect(page.locator("#focused")).toHaveText("true");
  await page.locator("#check").check();
  await expect(page.locator("#typed")).toHaveText("true");
  await page.locator("#double").dblclick();
  await expect(page.locator("#double")).toHaveText("double 1");
  await expect(page.locator("#double")).toHaveCSS("margin-top", "-4px");
  await expect(page.locator("#double")).toHaveCSS("width", "100px");
  await expect(page.locator("#double")).toHaveCSS("opacity", "0.5");
  await expect(page.locator("#svg")).toHaveAttribute("stroke-linecap", "round");
  await expect(page.locator("#svg path")).toHaveAttribute("stroke-width", "2");
  await expect(page.locator("#svg")).toHaveAttribute("viewBox", "0 0 10 10");

  await page.locator("#push").click();
  await expect(page).toHaveURL(/\/pricing$/);
});

test("useOptimistic, with two actions at once", async ({ page }) => {
  await page.goto("/hooks");
  await expect(page.locator("#text")).toHaveAttribute("data-ready", "");
  await page.locator("#second").click();
  await page.locator("#first").click();
  const items = page.locator("#items");
  await expect(items).toHaveText("b a, 0 saved");
  await expect(items).toHaveText("a b, 1 saved");
  await expect(items).toHaveText("a b, 2 saved");
});

test("forms and buttons with functions", async ({ page }) => {
  await page.goto("/hooks");
  await expect(page.locator("#text")).toHaveAttribute("data-ready", "");
  const done = page.locator("#done");
  await page.locator("#draft").click();
  await expect(done).toHaveText("draft a");
  await page.locator("#save").click();
  await expect(done).toHaveText("saved a");
  await page
    .locator("#buttons")
    .evaluate((form: HTMLFormElement) => form.requestSubmit(form.querySelector("#draft")));
  await expect(done).toHaveText("draft a");
  await page.locator("#buttons input").press("Enter");
  await expect(done).toHaveText("saved a");
  await page.locator("#fill").click();
  await page.locator("#save").click();
  await expect(done).toHaveText("saved buttons");

  await page.locator("#dispatch").click();
  await expect(page.locator("#dispatch")).toHaveText("dispatch true");
  await expect(page.locator("#status")).toHaveText("sending b");
  await expect(page.locator("#dispatch")).toHaveText("b! false");
  await expect(page.locator("#status")).toHaveText("ready");
  await page.locator("#start").click();
  await expect(page.locator("#start")).toHaveText("starting");
  await expect(page.locator("#dispatch")).toHaveText("b!c false");
  await expect(page.locator("#start")).toHaveText("start");
  await expect(page).toHaveURL(/\/hooks$/);
});

test("next/form", async ({ page }) => {
  await page.goto("/hooks");
  await page.locator("#search").fill("found");
  await page.locator("#search").press("Enter");
  await expect(page).toHaveURL(/\/hooks\?q=found$/);
  await expect(page.locator("#path")).toHaveText("/hooks found no slug");
});

test("next/dynamic and next/script", async ({ page }) => {
  await page.goto("/hooks");
  await expect(page.locator("#path")).toHaveText("/hooks none no slug");
  const chart = page.locator("#chart");
  await expect(chart).toHaveCSS("background-color", "rgb(9, 8, 7)");
  await expect(page.locator("#width")).toHaveText(/^\d+$/);
  await chart.click();
  await expect(chart).toHaveText("bars 2");
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.getByRole("button", { name: "Later" })).toHaveText("Later 1");
  await expect(page.locator("body")).toHaveAttribute("data-script", "ready");
  await expect(page.locator("body")).toHaveAttribute("data-count", "1");
  await expect(page.locator("body")).toHaveAttribute("data-later", "");
  expect(await page.evaluate(() => (window as unknown as { inline: number }).inline)).toBe(1);
});

test("works without JavaScript", async ({ browser, baseURL, dev }) => {
  test.skip(dev);
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: baseURL! });
  const page = await context.newPage();
  await page.goto("/pricing");
  await expect(page.getByRole("button", { name: /^A/ })).toHaveText("A 3");
  await expect(page.getByRole("button", { name: /^A/ })).toHaveCSS("color", "rgb(1, 2, 3)");
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.locator("h1")).toHaveText("Home");
  await context.close();
});

test("whatever a client component's own nodes are", async ({ page }) => {
  await page.goto("/roots");
  // Nothing at first, then in its own place.
  await expect(page.locator("#later + #after")).toHaveCount(1);
  await expect(page.locator("#hidden")).toBeVisible();
  for (const name of ["a", "b"])
    await page.evaluate((one) => dispatchEvent(new Event(`open-${one}`)), name);
  await expect(page.locator("#pairs")).toHaveText("a1a2b1b2");
  await page.locator("#switch").click();
  await expect(page.locator("#switched")).toHaveText("Open");
  expect(await page.locator("#big").evaluate((node) => node.namespaceURI)).toBe(
    "http://www.w3.org/2000/svg",
  );
  await page.locator("#order-b").fill("kept");
  await page.locator("#reverse").click();
  await expect(page.locator("#order input").first()).toHaveId("order-c");
  await expect(page.locator("#order-b")).toHaveValue("kept");
  await expect(page.locator("#order-b")).toBeFocused();
});

test("JSX in .js files", async ({ page }) => {
  await page.goto("/js");
  await expect(page.locator("h1")).toHaveText("JavaScript");
  await page.locator("input").fill("Ann");
  await expect(page.locator("output")).toHaveText("Hello Ann");
});

test("what's typed before a client component starts is kept", async ({ page, dev }) => {
  test.skip(dev, "what's fetched is in the build");
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/typed", { waitUntil: "commit" });
  await page.locator("#name").fill("Ann");
  await page.locator("#agree").check();
  await page.locator("#size").selectOption("large");
  await page.locator("#free").fill("free");
  release();
  await expect(page.locator("output")).toHaveText("Ann, true, large, same");
  await expect(page.locator("#name")).toHaveValue("Ann");
  await expect(page.locator("#agree")).toBeChecked();
  await expect(page.locator("#size")).toHaveValue("large");
  await expect(page.locator("#free")).toHaveValue("free");
});

test("client components that share a context, and props of every kind", async ({ page }) => {
  await page.goto("/new");
  await expect(page.locator("#values")).toHaveText("1970 1 true later");
  await page.locator("#values").click();
  await expect(page.locator("#values")).toHaveAttribute("data-on", "true");
  await expect(page.locator("#values")).toHaveText("1970 1 true later");
  await page.locator("#one").click();
  await expect(page.locator("#open")).toHaveText("none");
});

test("onNavigate and catchError", async ({ page, errors }) => {
  await page.goto("/new");
  await page.locator("#stays").click();
  await expect(page.locator("#stays")).toHaveText("stopped 1");
  await expect(page).toHaveURL(/\/new$/);
  await page.locator("#break").click();
  await expect(page.locator("#caught")).toHaveText("Oh no: broke 0");
  await page.locator("#count").click();
  await expect(page.locator("#caught")).toHaveText("Oh no: broke 1");
  await page.locator("#reset").click();
  await expect(page.locator("#break")).toHaveText("break");
  await page.locator("#go").click();
  await expect(page).toHaveURL(/\/about$/);
  errors.length = 0;
});

test("a client page in a template, and view transitions", async ({ page }) => {
  await page.goto("/new");
  await page.evaluate(() => {
    addEventListener("pageswap", (event) => {
      const { viewTransition } = event as unknown as { viewTransition: unknown };
      sessionStorage.setItem("transition", String(!!viewTransition));
    });
    location.href = "/new/ada";
  });
  await expect(page.locator(".template h1")).toHaveText("ada");
  expect(await page.evaluate(() => sessionStorage.getItem("transition"))).toBe("true");
  const title = page.locator("h1");
  expect(await title.evaluate((one) => getComputedStyle(one).viewTransitionName)).toBe("title");
  await page.locator("#count").click();
  await expect(page.locator("#count")).toHaveText("ada 1");
  expect(await title.evaluate((one) => getComputedStyle(one).viewTransitionName)).toBe("title");
});

/** The page's scripts as it fetches them, and the page with idle callbacks that never come. */
async function scriptsOf(page: Page, idle = true) {
  const fetched: string[] = [];
  page.on("request", (request) => {
    const name = /\/assets\/([a-z]+)-/.exec(request.url())?.[1];
    if (name) fetched.push(name);
  });
  if (!idle) await page.addInitScript(() => (window.requestIdleCallback = () => 0));
  return fetched;
}

test("client components that wait start on first use, with Preact fetched then", async ({
  page,
  dev,
}) => {
  test.skip(dev);
  const fetched = await scriptsOf(page, false);
  await page.goto("/waits");
  await expect(page.locator("#opener")).not.toHaveAttribute("data-started");
  expect(fetched).not.toContain("runtime");
  await page.locator("#first").hover();
  await expect.poll(() => fetched).toContain("runtime");
  await expect(page.locator("#first")).not.toHaveAttribute("data-started");
  await page.locator("#first").click();
  await expect(page.locator("#first")).toHaveText("first 1");
  await expect(page.locator("#second")).not.toHaveAttribute("data-started");
  await page.locator("#second").click();
  await expect(page.locator("#second")).toHaveText("second 1");
  await page.locator("#opener").click();
  await expect(page.locator("#note")).toBeVisible();
});

test("a click before anything is fetched counts", async ({ page, dev }) => {
  test.skip(dev);
  await scriptsOf(page, false);
  await page.route(/\/assets\/rest-/, async (route) => {
    await page.locator("#first").click();
    await route.continue();
  });
  await page.goto("/waits");
  await page.locator("#first").focus();
  await expect(page.locator("#first")).toHaveText("first 1");
});

test("those that wait are fetched when the page is idle", async ({ page, dev }) => {
  test.skip(dev);
  const fetched = await scriptsOf(page);
  await page.goto("/waits");
  await expect.poll(() => fetched).toContain("rest");
  await expect(page.locator("#first")).not.toHaveAttribute("data-started");
});

test("without commandfor, what has one starts with the page", async ({ page, dev }) => {
  test.skip(dev);
  await scriptsOf(page, false);
  await page.addInitScript(() => {
    delete (HTMLButtonElement.prototype as { commandForElement?: unknown }).commandForElement;
  });
  await page.goto("/waits");
  await expect(page.locator("#opener")).toHaveAttribute("data-started", "true");
  await expect(page.locator("#first")).not.toHaveAttribute("data-started");
});

test("one that starts when it's seen", async ({ page, dev }) => {
  test.skip(dev);
  await page.goto("/seen");
  const seen = page.locator("#seen");
  await page.waitForTimeout(300);
  await expect(seen).not.toHaveAttribute("data-started");
  await seen.scrollIntoViewIfNeeded();
  await expect(seen).toHaveAttribute("data-started", "true");
});

test("one on the screen starts with the page, and one below when it's reached", async ({
  page,
  dev,
}) => {
  test.skip(dev);
  await scriptsOf(page, false);
  await page.goto("/starts/above");
  await expect(page.locator("#above")).toHaveAttribute("data-started", "true");
  await expect(page.locator("#below")).not.toHaveAttribute("data-started");
  await page.locator("#below").click();
  await expect(page.locator("#below")).toHaveText("below 1");
});

test("with nothing on the screen, Preact waits until the page is idle", async ({ page, dev }) => {
  test.skip(dev);
  const fetched = await scriptsOf(page);
  await page.addInitScript(() => {
    window.requestIdleCallback = (run) => {
      addEventListener("now-idle", () => run({ didTimeout: false, timeRemaining: () => 9 }));
      return 0;
    };
  });
  for (const [path, id] of [
    ["/starts/below", "#below"],
    ["/starts/closed", "#closed"],
  ] as const) {
    fetched.length = 0;
    await page.goto(path);
    await page.waitForTimeout(300);
    expect(fetched).toEqual(["wake"]);
    await page.evaluate(() => dispatchEvent(new Event("now-idle")));
    await expect.poll(() => fetched).toContain("runtime");
    // What's below waits for the page to be idle again once its code is there.
    await expect
      .poll(async () => {
        await page.evaluate(() => dispatchEvent(new Event("now-idle")));
        return page.locator(id).getAttribute("data-started");
      })
      .toBe("true");
  }
});

test("with nothing on the screen, scrolling to one starts it", async ({ page, dev }) => {
  test.skip(dev);
  const fetched = await scriptsOf(page, false);
  await page.goto("/starts/below");
  await page.waitForTimeout(300);
  expect(fetched).toEqual(["wake"]);
  await page.locator("#below").scrollIntoViewIfNeeded();
  await expect(page.locator("#below")).toHaveAttribute("data-started", "true");
});

test("a click on one that's on the screen counts before Preact is there", async ({ page, dev }) => {
  test.skip(dev);
  await scriptsOf(page, false);
  await page.route(/\/assets\/rest-/, async (route) => {
    await page.locator("#above").click();
    await route.continue();
  });
  await page.goto("/starts/above");
  await expect(page.locator("#above")).toHaveText("above 1");
});

test("with only what starts when it's seen, Preact comes once one is near", async ({
  page,
  dev,
}) => {
  test.skip(dev);
  const fetched = await scriptsOf(page);
  await page.goto("/starts/seen");
  await page.waitForTimeout(500);
  expect(fetched).toEqual(["wake"]);
  const scrollTo = (short: number) =>
    page.locator("#seen").evaluate((one, short) => {
      scrollBy(0, one.getBoundingClientRect().top - innerHeight - short);
    }, short);
  await scrollTo(300);
  await page.waitForTimeout(300);
  expect(fetched).toEqual(["wake"]);
  await scrollTo(100);
  await expect.poll(() => fetched).toContain("rest");
  await expect(page.locator("#seen")).not.toHaveAttribute("data-started");
  await scrollTo(-50);
  await expect(page.locator("#seen")).toHaveAttribute("data-started", "true");
});

test("small ones come with the page's script and still start at their own time", async ({
  page,
  dev,
}) => {
  test.skip(dev);
  const fetched = await scriptsOf(page);
  await page.addInitScript(() => {
    window.requestIdleCallback = (run) => {
      addEventListener("now-idle", () => run({ didTimeout: false, timeRemaining: () => 9 }));
      return 0;
    };
  });
  await page.goto("/starts/mixed");
  await expect(page.locator("#above")).toHaveAttribute("data-started", "true");
  const before = [...fetched];
  await page.waitForTimeout(300);
  for (const id of ["#idle", "#used", "#seen"])
    await expect(page.locator(id)).not.toHaveAttribute("data-started");
  await expect
    .poll(async () => {
      await page.evaluate(() => dispatchEvent(new Event("now-idle")));
      return page.locator("#idle").getAttribute("data-started");
    })
    .toBe("true");
  for (const id of ["#used", "#seen"])
    await expect(page.locator(id)).not.toHaveAttribute("data-started");
  await page.locator("#used").click();
  await expect(page.locator("#used")).toHaveText("used 1");
  await page.locator("#seen").scrollIntoViewIfNeeded();
  await expect(page.locator("#seen")).toHaveAttribute("data-started", "true");
  expect(fetched).toEqual(before);
});

test("one that starts with the page, wherever it is", async ({ page, dev }) => {
  test.skip(dev);
  await scriptsOf(page, false);
  await page.goto("/starts/load");
  expect(await page.locator('link[rel=modulepreload][href*="/runtime-"]').count()).toBe(1);
  await expect(page.locator("#loaded")).toHaveAttribute("data-started", "true");
});

test("what's closed waits beside what's on the screen", async ({ page, dev }) => {
  test.skip(dev);
  await scriptsOf(page, false);
  await page.goto("/starts/beside");
  await expect(page.locator("#above")).toHaveAttribute("data-started", "true");
  await expect(page.locator("#noted")).toHaveAttribute("data-started", "true");
  await expect(page.locator("#closed")).not.toHaveAttribute("data-started");
});
