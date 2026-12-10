import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import sharp from "sharp";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { build, clear, page } from "./site.ts";

const running: ChildProcess[] = [];
const folders: string[] = [];

/** Runs a built server, and says where it is once it listens. */
async function run(command: string, file: string, env: Record<string, string> = {}) {
  const free = net.createServer().listen(0);
  await once(free, "listening");
  const { port } = free.address() as net.AddressInfo;
  await new Promise((done) => free.close(done));
  const child = spawn(command, [file], {
    env: { PATH: process.env.PATH!, PORT: String(port), ...env },
  });
  running.push(child);
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (data) => (output += String(data)));
  const origin = `http://localhost:${port}`;
  for (let i = 0; ; i++) {
    if (child.exitCode !== null || i > 100) throw new Error(`It didn't start: ${output}`);
    const up = await fetch(origin).then(
      (response) => response.body?.cancel().then(() => true),
      () => false,
    );
    if (up) break;
    await new Promise((done) => setTimeout(done, 50));
  }
  return { child, port, origin, output: () => output };
}

/** What a server answers to bytes fetch() wouldn't send. */
async function raw(port: number, text: string) {
  const socket = net.connect(port, "localhost");
  socket.write(text);
  let answer = "";
  for await (const part of socket) answer += String(part);
  return answer;
}

const LARGE = "some text of a page ".repeat(200);
const VIDEO = Uint8Array.from({ length: 200000 }, (_, i) => i % 251);

let site: Awaited<ReturnType<typeof build>>;
let server: Awaited<ReturnType<typeof run>>;
const get = (at: string, headers: Record<string, string> = {}, method = "GET") =>
  fetch(server.origin + at, { headers, method, redirect: "manual" });

beforeAll(async () => {
  const photo = await sharp({
    create: { width: 800, height: 600, channels: 3, background: "red" },
  })
    .jpeg()
    .toBuffer();
  site = await build(
    {
      "app/page.tsx": page("<p>home</p>"),
      "app/about/page.tsx": page(`<p>about ${LARGE}</p>`),
      "app/not-found.tsx": page("<p>nothing here</p>"),
      "app/hello/[name]/page.tsx": `import Image from "next/image";
export default async function Page({ params }) {
  return <p>hello {(await params).name} ${LARGE}<Image src="/photo.jpg" alt="" width={48} height={36} /></p>;
}`,
      "app/api/url/route.ts": `export const POST = (request) => Response.json({ url: request.url });`,
      "app/api/env/route.ts": `export const dynamic = "force-dynamic";
export const GET = () => Response.json({ word: process.env.WORD, mode: process.env.NODE_ENV });`,
      "app/api/slow/route.ts": `import { after } from "next/server";
export const dynamic = "force-dynamic";
export const GET = async () => {
  after(async () => {
    await new Promise((done) => setTimeout(done, 300));
    console.log("after is done");
  });
  await new Promise((done) => setTimeout(done, 300));
  return new Response("slow");
};`,
      "app/api/events/route.ts": `export const dynamic = "force-dynamic";
export const GET = () => new Response(new ReadableStream({
  start(controller) {
    controller.enqueue(new TextEncoder().encode("data: 1\\n\\n"));
  },
  cancel() { console.log("events are done"); },
}), { headers: { "content-type": "text/event-stream" } });`,
      "app/api/vary/route.ts": `export const dynamic = "force-dynamic";
export const GET = () => new Response("text", {
  headers: { "content-type": "text/plain", vary: "Cookie, Accept-Encoding" },
});`,
      "app/api/native/route.ts": `import { word } from "native";
export const dynamic = "force-dynamic";
export const GET = () => new Response(word);`,
      "node_modules/native/package.json": `{ "name": "native", "type": "module", "exports": "./index.js" }`,
      "node_modules/native/index.js": `export const word = import.meta.url.includes("node_modules") ? "outside" : "bundled";`,
      "public/photo.jpg": photo,
      "public/video.mp4": VIDEO,
      "public/a b.txt": "spaces",
      "public/docs/index.html": "<p>docs</p>",
      "public/_headers":
        "/about\n  X-Own: yes\n  Cache-Control: public, max-age=60\n/docs*\n  ! ETag",
      "public/_redirects": `# Old pages
/old /about 301
/blog/* /hello/:splat
/team/:who https://example.com/:who?a=b 308
/alias /about 200
/hello/gone /about
/up/* /:splat 302`,
    },
    { server: true },
    {},
    [{ name: "external", config: () => ({ ssr: { external: ["native"] } }) }],
  );
  server = await run("node", path.join(site.dir, "dist/server/index.js"), {
    WORD: "from outside",
    // As a container has it, which nothing can listen on here.
    HOSTNAME: "3f2a1b0c9d8e",
  });
}, 60000);

afterAll(() => {
  for (const child of running) child.kill("SIGKILL");
  for (const dir of folders) fs.rmSync(dir, { recursive: true, force: true });
  clear();
});

test("built pages are files, and the rest is rendered", async () => {
  expect(fs.existsSync(path.join(site.dir, "dist/client/about.html"))).toBe(true);
  const about = await get("/about");
  expect(await about.text()).toContain("<p>about");
  expect(about.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(about.headers.get("x-own")).toBe("yes");
  expect(about.headers.get("cache-control")).toBe("public, max-age=60");
  expect((await get("/")).headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
  expect(await (await get("/hello/Ada")).text()).toContain("hello Ada");
  expect(await (await get("/a%20b.txt")).text()).toBe("spaces");
  const docs = await get("/docs");
  expect(await docs.text()).toBe("<p>docs</p>");
  expect(docs.headers.has("etag")).toBe(false);
  const missing = await get("/not/here");
  expect(missing.status).toBe(404);
  expect(await missing.text()).toContain("nothing here");
  expect((await get("/about", {}, "POST")).status).toBe(405);
  for (const file of ["/_headers", "/_redirects"]) expect((await get(file)).status).toBe(404);
  const head = await get("/about", {}, "HEAD");
  expect(Number(head.headers.get("content-length"))).toBe(site.bytes("about.html").length);
  expect(await head.text()).toBe("");
});

test("paths with another way to write them", async () => {
  const to = async (at: string) => {
    const response = await get(at);
    return `${response.status} ${response.headers.get("location")}`;
  };
  expect(await to("/about/?q=1")).toBe("307 /about?q=1");
  expect(await to("/about.html")).toBe("307 /about");
  expect(await to("/index.html")).toBe("307 /");
  expect(await to("/docs/")).toBe("307 /docs");
  expect(await to("/hello/Ada/")).toBe("308 /hello/Ada");
});

test("_redirects", async () => {
  const to = async (at: string) => {
    const response = await get(at);
    return `${response.status} ${response.headers.get("location")}`;
  };
  expect(await to("/old?q=1")).toBe("301 /about?q=1");
  expect(await to("/blog/a/b")).toBe("302 /hello/a/b");
  expect(await to("/team/ada")).toBe("308 https://example.com/ada?a=b");
  // One for a single path comes before the code that would answer it.
  expect(await to("/hello/gone")).toBe("302 /about");
  expect(await (await get("/alias")).text()).toContain("<p>about");
  // The path can't make it another site's.
  expect(await to("/up//example.com")).toBe("302 /example.com");
  expect(await to("/up/%5Cexample.com")).toBe("302 /%5Cexample.com");
});

test("a file that didn't change isn't sent again", async () => {
  const etag = (await get("/about", { "accept-encoding": "identity" })).headers.get("etag")!;
  expect(etag).toMatch(/^"\w{32}"$/);
  for (const known of [etag, `W/${etag}`, `"other", ${etag}`]) {
    const again = await get("/about", { "if-none-match": known });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
  }
  expect((await get("/about", { "if-none-match": '"other"' })).status).toBe(200);
});

test("parts of a file, which video needs", async () => {
  const part = async (range: string, more = {}) => {
    const response = await get("/video.mp4", { range, ...more });
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { status: response.status, range: response.headers.get("content-range"), bytes };
  };
  const total = VIDEO.length;
  expect(await part("bytes=0-1")).toEqual({
    status: 206,
    range: `bytes 0-1/${total}`,
    bytes: VIDEO.slice(0, 2),
  });
  expect((await part("bytes=199990-")).bytes).toEqual(VIDEO.slice(199990));
  expect((await part("bytes=-5")).bytes).toEqual(VIDEO.slice(-5));
  expect((await part("bytes=199990-999999")).bytes).toEqual(VIDEO.slice(199990));
  expect(await part(`bytes=${total}-`)).toMatchObject({ status: 416, range: `bytes */${total}` });
  expect((await part("bytes=0-1", { "if-range": '"old"' })).status).toBe(200);
  expect((await part("bytes=0-1,4-5")).status).toBe(200);
});

test("text is gzipped", async () => {
  for (const at of ["/about", "/hello/Ada"]) {
    const answer = await raw(
      server.port,
      `GET ${at} HTTP/1.1\r\nHost: localhost\r\nAccept-Encoding: br, gzip\r\nConnection: close\r\n\r\n`,
    );
    expect(answer.toLowerCase(), at).toContain("content-encoding: gzip");
    expect(answer.toLowerCase(), at).toContain("vary: accept-encoding");
    expect(await (await get(at)).text(), at).toContain(LARGE.trim());
  }
  for (const encoding of ["identity", "gzip;q=0", "br"])
    expect(
      (await get("/about", { "accept-encoding": encoding })).headers.has("content-encoding"),
    ).toBe(false);
  expect((await get("/video.mp4")).headers.has("content-encoding")).toBe(false);
  expect((await get("/api/vary")).headers.get("vary")).toBe("Cookie, Accept-Encoding");
});

test("requests that aren't valid don't reach files or stop the server", async () => {
  fs.writeFileSync(path.join(site.dir, "dist/secret.txt"), "secret");
  const ask = (line: string, host = "localhost") =>
    raw(server.port, `${line} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
  for (const at of [
    "/../secret.txt",
    "/..%2fsecret.txt",
    "/%2e%2e/secret.txt",
    "/..%5csecret.txt",
    "/assets/../../secret.txt",
    "/../server/handler.js",
    "//etc/passwd",
    "/%00",
    "/%",
  ]) {
    const answer = await ask(`GET ${at}`);
    expect(answer, at).toMatch(/^HTTP\/1\.1 (404|400|308|307) /);
    expect(answer, at).not.toContain("secret\r\n");
  }
  expect(await ask("GET http://example.com/")).toMatch(/^HTTP\/1\.1 400 /);
  expect(await ask("GET /", "a/b?c")).toMatch(/^HTTP\/1\.1 400 /);
  expect(await ask("GET //example.com/")).not.toMatch(/location: (https?:)?\/\/example/i);
  expect((await get("/")).status).toBe(200);
});

test("the request's URL, behind a proxy too", async () => {
  const url = async (headers: Record<string, string>) =>
    ((await (await get("/api/url?q=1", headers, "POST")).json()) as { url: string }).url;
  expect(await url({})).toBe(`${server.origin}/api/url?q=1`);
  expect(await url({ "x-forwarded-proto": "https" })).toBe(
    `${server.origin.replace("http", "https")}/api/url?q=1`,
  );
});

test("the environment it runs in, and packages left out of it", async () => {
  expect(await (await get("/api/env")).json()).toEqual({
    word: "from outside",
    mode: "production",
  });
  expect(await (await get("/api/native")).text()).toBe("outside");
});

test("images are resized once", async () => {
  const at = "/_next/image?url=%2Fphoto.jpg&w=96&q=75";
  const all = await Promise.all(
    Array.from({ length: 5 }, async () => {
      const response = await get(at, { accept: "image/webp" });
      expect(response.headers.get("content-type")).toBe("image/webp");
      return Buffer.from(await response.arrayBuffer());
    }),
  );
  expect((await sharp(all[0]).metadata()).width).toBe(96);
  expect(all.every((one) => one.equals(all[0]!))).toBe(true);
});

test("events come as they're sent, and end when the browser leaves", async () => {
  const leave = new AbortController();
  const response = await fetch(`${server.origin}/api/events`, { signal: leave.signal });
  const { value } = await response.body!.getReader().read();
  expect(new TextDecoder().decode(value)).toBe("data: 1\n\n");
  leave.abort();
  await expect.poll(server.output).toContain("events are done");
});

test.each([
  ["once", ["SIGTERM"]],
  ["twice", ["SIGINT", "SIGINT"]],
  ["in two ways", ["SIGTERM", "SIGINT"]],
] as const)("it ends what it's doing before it stops, told %s", async (_, signals) => {
  const own = await run("node", path.join(site.dir, "dist/server/index.js"));
  const slow = fetch(`${own.origin}/api/slow`).then((response) => response.text());
  await new Promise((done) => setTimeout(done, 100));
  const exit = once(own.child, "exit");
  for (const signal of signals) {
    own.child.kill(signal);
    await new Promise((done) => setTimeout(done, 30));
  }
  expect(await slow).toBe("slow");
  expect(await exit).toEqual([0, null]);
  expect(own.output()).toContain("after is done");
});

test("dist is all it needs, and Bun runs its handler", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tinynext-"));
  folders.push(dir);
  fs.cpSync(path.join(site.dir, "dist"), path.join(dir, "dist"), { recursive: true });
  const moved = await run("node", path.join(dir, "dist/server/index.js"));
  expect(await (await fetch(`${moved.origin}/about`)).text()).toContain("<p>about");
  expect(await (await fetch(`${moved.origin}/hello/Ada`)).text()).toContain("hello Ada");
  const bun = await run("bun", path.join(dir, "dist/server/handler.js"));
  expect(await (await fetch(`${bun.origin}/about`)).text()).toContain("<p>about");
  expect(await (await fetch(`${bun.origin}/hello/Ada`)).text()).toContain("hello Ada");
});

test("build.outDir has both folders", async () => {
  const { dir } = await build(
    { "app/page.tsx": page("<p>home</p>") },
    { server: true },
    { outDir: "out" },
  );
  const own = await run("node", path.join(dir, "out/server/index.js"));
  expect(await (await fetch(own.origin)).text()).toContain("<p>home</p>");
  expect(fs.existsSync(path.join(dir, "dist"))).toBe(false);
});
