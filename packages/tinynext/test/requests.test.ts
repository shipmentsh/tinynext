import crypto from "node:crypto";

import { expect, test, vi } from "vite-plus/test";

vi.mock("virtual:tinynext/env", () => ({
  dev: false,
  workers: false,
  key: crypto.randomBytes(32).toString("base64"),
}));

const { handleAction, registerAction } = await import("../src/server/actions.ts");
const { callRoute } = await import("../src/server/handlers.ts");

type Bound = { bind: (self: null, ...args: unknown[]) => { $bound: string } };
const remove = registerAction("f/remove", (name: string) => `removed ${name}`) as Bound;
const preview = registerAction("f/preview", (name: string) => `preview of ${name}`) as Bound;
const actions = { f: async () => ({ remove, preview }) };

function post(id: string, body: BodyInit, headers: Record<string, string> = {}) {
  const url = new URL(`https://site.test/_actions/${id}`);
  const request = new Request(url, {
    method: "POST",
    body,
    headers: {
      origin: url.origin,
      "x-action": "1",
      "content-type": "application/json",
      ...headers,
    },
    duplex: "half",
  } as RequestInit);
  return handleAction({ request, url, after: [] }, actions);
}

test("what an action is bound to only works for that action", async () => {
  const { $bound } = preview.bind(null, "admin");
  const call = (id: string) => post(id, JSON.stringify({ bound: $bound, args: [] }));
  expect(await (await call("f/preview")).json()).toEqual({
    value: "preview of admin",
    reload: false,
  });
  expect((await call("f/remove")).status).toBe(410);
});

test("a body over 1 MB is refused, with or without its length", async () => {
  const large = JSON.stringify({ args: ["x".repeat(1000001)] });
  const length = String(new TextEncoder().encode(large).length);
  expect((await post("f/preview", large, { "content-length": length })).status).toBe(413);
  const chunked = new ReadableStream({
    start(controller) {
      for (let i = 0; i < 3; i++)
        controller.enqueue(new TextEncoder().encode(large.slice(0, 500000)));
      controller.close();
    },
  });
  expect((await post("f/preview", chunked)).status).toBe(413);
});

test("HEAD answers a route's GET without its body", async () => {
  const route = { load: async () => ({ GET: () => new Response("hello", { status: 201 }) }) };
  const url = new URL("https://site.test/feed");
  const call = (method: string) =>
    callRoute(route as never, {}, { request: new Request(url, { method }), url, after: [] });
  expect(await (await call("GET")).text()).toBe("hello");
  const head = await call("HEAD");
  expect(head.status).toBe(201);
  expect(head.body).toBeNull();
});
