import { key } from "virtual:tinynext/env";

// Rendering can't wait, so signing is HMAC-SHA-256 written out here. Checking uses Web Crypto.
const primes: number[] = [];
for (let n = 2; primes.length < 64; n++) if (primes.every((prime) => n % prime)) primes.push(n);
const fraction = (root: number) => ((root - Math.floor(root)) * 2 ** 32) >>> 0;
const K = primes.map((prime) => fraction(Math.cbrt(prime)));
const START = primes.slice(0, 8).map((prime) => fraction(Math.sqrt(prime)));

const rotate = (x: number, n: number) => (x >>> n) | (x << (32 - n));

function sha256(bytes: Uint8Array) {
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bytes.length / 2 ** 29));
  view.setUint32(padded.length - 4, bytes.length * 8);
  const hash = [...START];
  const w = new Uint32Array(64);
  for (let at = 0; at < padded.length; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(at + i * 4);
    for (let i = 16; i < 64; i++) {
      const [x, y] = [w[i - 15]!, w[i - 2]!];
      w[i] =
        w[i - 16]! +
        (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) +
        w[i - 7]! +
        (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, h] = hash as [number, number, number, number, ...number[]];
    for (let i = 0; i < 64; i++) {
      const t1 =
        (h! +
          (rotate(e!, 6) ^ rotate(e!, 11) ^ rotate(e!, 25)) +
          ((e! & f!) ^ (~e! & g!)) +
          K[i]! +
          w[i]!) |
        0;
      const t2 =
        ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) | 0, c, b, a, (t1 + t2) | 0];
    }
    [a, b, c, d, e, f, g, h].forEach((value, i) => (hash[i] = (hash[i]! + value!) | 0));
  }
  const out = new DataView(new ArrayBuffer(32));
  hash.forEach((value, i) => out.setUint32(i * 4, value >>> 0));
  return new Uint8Array(out.buffer);
}

const secret = Uint8Array.from(atob(key), (char) => char.charCodeAt(0));
const padWith = (byte: number) => new Uint8Array(64).map((_, i) => byte ^ (secret[i] ?? 0));
const [inner, outer] = [padWith(0x36), padWith(0x5c)];
const join = (one: Uint8Array, other: Uint8Array) => {
  const both = new Uint8Array(one.length + other.length);
  both.set(one);
  both.set(other, one.length);
  return both;
};
const toBase64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const fromBase64 = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) =>
    char.charCodeAt(0),
  );

/** The signature's length in the token, before the JSON. */
const SIGNATURE = 43;

/** What an action is bound to, as the page sends it: signed, so the browser can't change it. */
export function sign(args: unknown[], scope = "") {
  const json = JSON.stringify(args);
  const text = new TextEncoder().encode(scope ? `${scope}\0${json}` : json);
  return toBase64(sha256(join(outer, sha256(join(inner, text))))) + json;
}

let verifying: Promise<CryptoKey> | undefined;

/** The bound arguments, or null when they aren't what this build signed for this action. */
export async function verify(token: string, scope = ""): Promise<unknown[] | null> {
  verifying ??= crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, [
    "verify",
  ]);
  const json = token.slice(SIGNATURE);
  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await verifying,
      fromBase64(token.slice(0, SIGNATURE)),
      new TextEncoder().encode(scope ? `${scope}\0${json}` : json),
    );
    return valid ? (JSON.parse(json) as unknown[]) : null;
  } catch {
    return null;
  }
}
