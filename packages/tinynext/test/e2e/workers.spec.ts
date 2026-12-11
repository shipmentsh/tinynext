import { expect, test, watchElements } from "./base.ts";

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: "name", value: "Ada", url: baseURL! }]);
});

test("a built page has bindings and no JavaScript", async ({ page, dev }) => {
  await page.goto("/");
  await expect(page.locator("#data")).toHaveText("null, hello from a binding");
  if (!dev) expect(await page.locator("script:not([type=speculationrules])").count()).toBe(0);
});

test("images", async ({ page, request, dev }) => {
  await page.goto("/media");
  await page.locator("#more").click();
  const src = async (id: string) => {
    const image = page.locator(id);
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
    return image.evaluate((img: HTMLImageElement) => img.currentSrc);
  };
  const first = await src("#first");
  const last = await src("#later-public");
  const own = await src("#public");
  await expect(page.locator("#loaded")).toHaveText("loaded 1");
  if (dev) return;
  expect(first).toMatch(/\/assets\/photo-[\w-]+\.640\.webp$/);
  expect(await src("#later")).toMatch(/\/assets\/photo-[\w-]+\.48\.webp$/);
  expect(own).toContain("/_next/image?url=%2Fphoto.jpg&w=384&q=75");
  expect(last).toContain("/_next/image?");

  const get = (query: string, accept = "image/avif,image/webp") =>
    request.get(`/_next/image?${query}`, { headers: { accept }, maxRedirects: 0 });
  const made = await get("url=%2Fphoto.jpg&w=384&q=75");
  expect(made.status()).toBe(200);
  expect(made.headers()["content-type"]).toBe("image/webp");
  expect(made.headers()["cache-control"]).toContain("public");
  const size = (await made.body()).length;
  expect(size).toBeLessThan((await (await request.get("/photo.jpg")).body()).length);
  expect((await get("url=%2Fphoto.jpg&w=384&q=75", "image/png")).status()).toBe(302);
  for (const query of [
    "url=%2Fphoto.jpg&w=385&q=75",
    "url=%2Fphoto.jpg&w=384&q=74",
    "url=https%3A%2F%2Fexample.com%2Fa.jpg&w=384&q=75",
    "url=%2F%5Cexample.com%2Fa.jpg&w=384&q=75",
    "w=384&q=75",
  ])
    expect((await get(query)).status(), query).toBe(400);
  const gone = await get("url=%2Fgone.jpg&w=384&q=75");
  expect(new URL(gone.headers().location!).pathname).toBe("/gone.jpg");
});

test("social cards", async ({ page, request }) => {
  const width = async (path: string) => {
    const response = await request.get(path);
    expect(response.headers()["content-type"], path).toBe("image/png");
    return (await response.body()).readUInt32BE(16);
  };
  await page.goto("/cards/some%20one");
  await expect(page.locator("h1")).toHaveText("some one Ada");
  const card = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(card).toBe("/cards/some%20one/opengraph-image.png");
  expect(await width(card!)).toBe(600);
  expect(await width("/opengraph-image.png")).toBe(300);
});

test("live parts", async ({ page, request, dev }) => {
  await page.goto("/pricing?plan=pro");
  await expect(page.locator("#account")).toHaveText("Hi Ada");
  await expect(page.locator("#plan")).toHaveText("plan pro");
  await expect(page.locator("#slow")).toHaveText("built, not live");

  // A client component in one, with a server child.
  await expect(async () => {
    await page.locator(".menu").click();
    await expect(page.locator(".menu")).toHaveText("Ada open", { timeout: 100 });
  }).toPass();
  await expect(page.locator("#menu-body em")).toHaveText("server child");
  const a = page.getByRole("button", { name: /^A \d/ });
  await a.click();
  await expect(a).toHaveText("A 4");
  const ids = await page.locator("button[id]").evaluateAll((all) => all.map((one) => one.id));
  expect(new Set(ids).size).toBe(ids.length);
  if (dev) return;

  const html = await (await request.get("/pricing", { headers: { cookie: "name=Ada" } })).text();
  expect(html).toContain('<p id="account">…</p>');
  expect(html).not.toContain("Ada");
  const id = /<!--\$l([^>]+)-->/.exec(html)![1]!;
  const part = await request.get(`/_live?ids=${id}&u=/pricing`, { headers: { cookie: "name=Bo" } });
  expect(await part.text()).toContain("Hi Bo");
  expect(part.headers()["cache-control"]).toBe("private, no-store");
  expect(await (await request.get(`/_live?ids=nope&u=/pricing`)).json()).toEqual({ parts: {} });
  expect((await request.get(`/_live?ids=${id}&u=https://example.com/pricing`)).status()).toBe(400);
  expect((await request.get(`/_live?ids=${id}&u=/api`)).status()).toBe(404);
  expect((await request.post(`/_live?ids=${id}&u=/api`)).status()).toBe(404);
});

test(
  "the page around a live part doesn't change when it hydrates",
  { tag: "@build" },
  async ({ page, errors }) => {
    await page.route("**/_live*", (route) => route.abort());
    const changed = await watchElements(page);
    await page.goto("/pricing");
    await expect(page.getByRole("button", { name: /^A \d/ })).toHaveAttribute("data-on", "true");
    expect(await changed()).toBe(0);
    await expect(page.locator("#account")).toHaveText("…");
    expect(errors.every((error) => error.includes("ERR_FAILED"))).toBe(true);
    errors.length = 0;
  },
);

test("a client component that's replaced before it starts", async ({ page }) => {
  await page.addInitScript(() => {
    const idle = window.requestIdleCallback;
    window.requestIdleCallback = (run) => idle((deadline) => setTimeout(run, 500, deadline));
  });
  await page.goto("/replaced");
  await expect(page.locator("#live")).toHaveText("Ada");
  await expect(async () => {
    await page.locator(".menu").click();
    await expect(page.locator(".menu")).toHaveText("lazy open", { timeout: 100 });
  }).toPass();
});

test("live parts whose parents load in another order", async ({ page }) => {
  for (let i = 0; i < 2; i++) {
    await page.goto("/order");
    await expect(page.locator("#first")).toHaveText(/^first \d/);
    await expect(page.locator("#second")).toHaveText(/^second \d/);
  }
});

test("an element outside its component is each visitor's own", async ({
  page,
  request,
  baseURL,
  dev,
}) => {
  for (const name of ["Ann", "Bob"]) {
    await page.context().addCookies([{ name: "name", value: name, url: baseURL! }]);
    await page.goto("/shared");
    await expect(page.locator("#shared")).toHaveText(name);
  }
  if (dev) return;
  const get = (name: string) =>
    request.get("/_live?ids=0&u=/shared", { headers: { cookie: `name=${name}` } });
  expect(await (await get("Cy")).text()).toContain("Cy");
  expect((await request.get("/_live?u=http://")).status()).toBe(400);
});

test("fields with any name, and arguments of an action", async ({ page }) => {
  await page.goto("/fields");
  await page.locator("#box").click();
  await expect(page.locator("#box")).toHaveText("box 1");
  await expect(page.locator("#clobbered [name]")).toHaveCount(5);
  await page.locator("#save").click();
  await expect(page).toHaveURL(/\/thanks\?name=7-own-false$/);
  await page.goto("/fields");
  await page.locator("#remove").click();
  await expect(page).toHaveURL(/\/thanks\?name=own$/);
});

test("a redirect to the same page", async ({ page }) => {
  await page.goto("/fields");
  const loaded = page.waitForEvent("load");
  await page.locator("#jump").click();
  await loaded;
  await expect(page).toHaveURL(/\/fields#top$/);
});

test("a live part can redirect", async ({ page }) => {
  await page.goto("/leaves");
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.locator("h1")).toHaveText("About");
});

test("server-rendered pages", async ({ page, request }) => {
  await page.goto("/user/5");
  await expect(page).toHaveTitle("User 5");
  await expect(page.locator("#user")).toHaveText("user 5");
  const counter = page.locator("[data-on=true]");
  await counter.click();
  await expect(counter).toHaveText("server 8");

  const get = (path: string) => request.get(path, { maxRedirects: 0 });
  const missing = await get("/user/none");
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain("Nothing here");
  const old = await get("/user/old");
  expect(old.status()).toBe(307);
  expect(old.headers().location).toBe("/pricing");
  expect((await get("/user/5/")).status()).toBe(308);
  expect((await get("/cookie")).headers()["cache-control"]).toBe("private, no-store");
  expect(
    await (await request.get("/cookie", { headers: { "user-agent": "me<b>" } })).text(),
  ).toContain("me&lt;b>");
  expect((await request.post("/cookie")).status()).toBe(405);
});

test("params that generateStaticParams leaves out", async ({ request }) => {
  expect(await (await request.get("/plans/a")).text()).toContain("plan a");
  expect((await request.get("/plans/z")).status()).toBe(404);
});

test("error.tsx", async ({ page, dev, errors }) => {
  const response = await page.goto("/user/bad");
  expect(response!.status()).toBe(500);
  errors.length = 0;
  if (dev) return;
  await expect(page.locator("#error")).toHaveText("This page failed to render. 0");
  await page.locator("#error").click();
  await expect(page.locator("#error")).toHaveText("This page failed to render. 1");
  const [again] = await Promise.all([
    page.waitForResponse("**/user/bad"),
    page.locator("#reset").click(),
  ]);
  expect(again.status()).toBe(500);
  errors.length = 0;
});

test("error.tsx shows when a client component fails", async ({ page, errors }) => {
  await page.goto("/user/1");
  await page.locator("#break").click();
  await expect(page.locator("#error")).toHaveText("broke in the browser 0");
  await page.locator("#error").click();
  await expect(page.locator("#error")).toHaveText("broke in the browser 1");
  await expect(page.locator("#user")).toHaveCount(0);
  // Dev's preact/debug logs it again.
  const failed = errors.splice(0);
  expect(failed.length).toBeGreaterThan(0);
  expect(failed.every((error) => error.includes("broke in the browser"))).toBe(true);
});

test("files and server-rendered pages under the same path", async ({ page, request }) => {
  const heading = async (path: string, text: string) => {
    await page.goto(path);
    await expect(page.locator("h1")).toHaveText(text);
  };
  await heading("/", "Home");
  await heading("/about", "About");
  await heading("/anything", "page anything");
  await heading("/list/new", "new list");
  await heading("/list/5", "list 5");
  const missing = await request.get("/not/here");
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain("Nothing here");
});

test("route.ts", async ({ request }) => {
  expect(await (await request.get("/api?q=x")).json()).toEqual({ q: "x" });
  const posted = await request.post("/api", { data: "body" });
  expect(await posted.json()).toEqual({ got: "body" });
  expect(posted.headers()["set-cookie"]).toContain("posted=yes; Path=/");
  expect((await request.delete("/api")).status()).toBe(405);
});

test("actions from client components", async ({ page }) => {
  await page.goto("/contact");
  await page.locator("#add").click();
  await expect(page.locator("#add")).toHaveText("sum 5");

  await page.locator("#check-email").fill("a@b.c");
  await page.locator("#check").click();
  await expect(page.locator("#state")).toHaveText("1 true");
  await expect(page.locator("#check")).toHaveText("sending");
  await expect(page.locator("#state")).toHaveText("sent 1 false");
  await expect(page.locator("#check")).toHaveText("check");
  await expect(page.locator("#check-email")).toHaveValue("");
  await page.locator("#check").click();
  await expect(page.locator("#state")).toHaveText("no email 2 false");

  // An action passed as a prop. Its cookie shows once revalidatePath reloads the page.
  await page.locator("#name-form input").fill("Bea");
  await page.locator("#rename").click();
  await expect(page.locator("#name")).toHaveText("Bea");
});

test("a form in a server component", async ({ page }) => {
  await page.goto("/contact");
  await page.locator("#send-form input").fill("a@b.c");
  await page.locator("#send").click();
  await expect(page).toHaveURL(/\/thanks$/);

  await page.goto("/contact");
  await page.locator("#color").click();
  await expect(page).toHaveURL(/\/thanks\?color=red/);
});

test("forms without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: baseURL! });
  const page = await context.newPage();
  await page.goto("/contact");
  await page.locator("#state-form input[name=email]").fill("a@b.c");
  await page.locator("#dispatch").click();
  await expect(page).toHaveURL(/\/contact$/);
  await page.locator("#color").click();
  await expect(page).toHaveURL(/\/thanks\?color=red/);
  await page.goto("/contact");
  await page.locator("#send-form input").fill("a@b.c");
  await page.locator("#send").click();
  await expect(page).toHaveURL(/\/thanks$/);
  await context.close();
});

test("what actions refuse", async ({ request, baseURL, dev }) => {
  const html = await (await request.get("/contact")).text();
  const path = /\/_actions\/[^"]+/.exec(html)![0];
  const post = (at: string, headers: Record<string, string>, data = "[]") =>
    request.post(at, {
      headers: { "content-type": "application/json", ...headers },
      data,
      maxRedirects: 0,
    });
  const origin = baseURL!;
  expect((await post(path, { origin: "https://evil.test" })).status()).toBe(403);
  expect((await post(path, {})).status()).toBe(403);
  expect((await request.get(path)).status()).toBe(405);
  expect((await post(path, { origin, "sec-fetch-site": "cross-site" })).status()).toBe(403);
  expect((await post("/_actions/nope/nope", { origin })).status()).toBe(410);
  expect((await post(path.replace(/[^/]+$/, "constructor"), { origin })).status()).toBe(410);
  expect((await post(path, { origin }, "{")).status()).toBe(400);
  // What the server bound an action to is signed.
  const bound = /formaction="([^"]+)"/i.exec(html)![1]!.replaceAll("&amp;", "&");
  expect(bound).toContain("%24bound=");
  const send = (at: string) =>
    request.post(at, { headers: { origin }, multipart: {}, maxRedirects: 0 });
  expect((await send(bound)).status()).toBe(303);
  expect((await send(bound.replace("red", "rex"))).status()).toBe(410);
  // It's always a 413, but Miniflare often drops it, since the body isn't read. In dev that shows
  // Vite's error overlay in every open page.
  if (dev) return;
  const large = await post(path, { origin }, `["${"x".repeat(1000001)}"]`);
  expect([413, 500]).toContain(large.status());
});

test("actions inside components", async ({ page }) => {
  await page.goto("/new");
  await page.locator("[name=note]").fill("milk");
  await page.locator("#remember").click();
  await expect(page.locator("#note")).toHaveText("milk");
  await page.locator("#leave").click();
  await expect(page).toHaveURL(/\/thanks\?name=Di$/);
});

test("loading.tsx, and a client page with searchParams", async ({ page, request, dev }) => {
  await page.goto("/waits?q=tea");
  await expect(async () => {
    await page.locator("#count").click();
    await expect(page.locator("#count")).toHaveText(/^tea [1-9]/, { timeout: 100 });
  }).toPass();
  if (!dev) expect(await (await request.get("/waits")).text()).toContain("Loading");
});

test("notFound() under a loading.tsx", async ({ page }) => {
  await page.goto("/waits/gone");
  await expect(page.locator("h1")).toHaveText("Nothing here");
  await expect(page.locator("#loading")).toHaveCount(0);
});

test("middleware runs before what its matcher names", async ({ request }) => {
  const about = await request.get("/about");
  expect(about.headers()["x-matched"]).toBe("/about");
  expect((await request.get("/")).headers()["x-matched"]).toBeUndefined();
  const away = await request.get("/guarded", { maxRedirects: 0 });
  expect(away.status()).toBe(307);
  expect(away.headers().location).toMatch(/\/about$/);
  const past = await request.get("/guarded", { headers: { cookie: "pass=1" } });
  expect(await past.text()).toContain("past the middleware");
  const renamed = await request.get("/renamed");
  expect(renamed.status()).toBe(200);
  expect(await renamed.text()).toBe(await about.text());
});

test("a page that revalidates is kept, and made again after", async ({ page, request, dev }) => {
  await page.goto("/kept");
  await expect(page.locator("#visitor")).toHaveText("Ada ran");
  if (dev) return;
  const made = async () => /id="made">(\d+)/.exec(await (await request.get("/kept")).text())![1]!;
  const first = await made();
  expect(await made()).toBe(first);
  // What a visitor's request has is in its live parts, never in the page that's kept.
  const kept = await request.get("/kept", { headers: { cookie: "name=Grace" } });
  expect(await kept.text()).not.toContain("Grace");
  // Middleware runs for it, which a CDN in front wouldn't.
  expect(kept.headers()["cache-control"]).toBeUndefined();
  await new Promise((done) => setTimeout(done, 2100));
  expect(await made()).toBe(first);
  await expect.poll(made).not.toBe(first);

  const before = await made();
  await page.goto("/kept");
  await page.locator("#remake").click();
  await expect(page.locator("#made")).not.toHaveText(before);
  expect(await made()).toBe(await page.locator("#made").textContent());
});

test("a rewritten page's live parts are those of where it went", async ({ page }) => {
  await page.goto("/swapped");
  await expect(page.locator("#visitor")).toContainText("Ada");
  await expect(page).toHaveURL(/\/swapped$/);
});

test("a route.ts that revalidates keeps GET, made without the request", async ({
  request,
  dev,
}) => {
  if (dev) return;
  const made = async (query = "") => (await (await request.get(`/api/kept${query}`)).json()).made;
  const first = await made();
  expect(await made("?page=2")).toBe(first);
  const answer = await request.get("/api/kept");
  expect(answer.headers()["cache-control"]).toBe("s-maxage=2, stale-while-revalidate=31535998");
  const head = await request.head("/api/kept");
  expect(head.status()).toBe(200);
  expect(await head.text()).toBe("");
  expect((await request.post("/api/kept")).status()).toBe(204);
  // One that reads the request is made for each.
  expect(await (await request.get("/api/kept/who", { headers: { cookie: "a=1" } })).text()).toBe(
    "a=1",
  );
  expect(await (await request.get("/api/kept/who", { headers: { cookie: "b=2" } })).text()).toBe(
    "b=2",
  );
});
