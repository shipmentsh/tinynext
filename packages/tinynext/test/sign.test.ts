import crypto from "node:crypto";

import { expect, test, vi } from "vite-plus/test";

const secret = crypto.randomBytes(32);
vi.mock("virtual:tinynext/env", () => ({ key: secret.toString("base64") }));

const { sign, verify } = await import("../src/server/sign.ts");

test("signs like Node's HMAC-SHA-256, and checks it", async () => {
  for (const args of [[], ["red"], [{ text: "é".repeat(200) }], ["x".repeat(5000), 1, null]]) {
    const json = JSON.stringify(args);
    const token = sign(args);
    expect(token).toBe(crypto.createHmac("sha256", secret).update(json).digest("base64url") + json);
    expect(await verify(token)).toEqual(args);
    expect(await verify(token.replace(json, JSON.stringify([...args, 0])))).toBeNull();
  }
  expect(await verify("short")).toBeNull();
});

test("scoped tokens cannot be replayed against another action", async () => {
  const token = sign(["admin"], "fileA/preview");
  expect(await verify(token, "fileA/preview")).toEqual(["admin"]);
  expect(await verify(token, "fileB/delete")).toBeNull();
  expect(await verify(token)).toBeNull();
});
