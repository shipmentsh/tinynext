import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** What installs and builds make, which git and a new site leave out. */
export const IGNORED = [
  "node_modules/",
  "dist/",
  ".tinynext/",
  ".cloudflare/",
  ".env*",
  ".DS_Store",
];

/** A starter's folder: beside dist/ in the package, at the root in the repository. */
export const starterDir = (name: string) => {
  const packed = fileURLToPath(new URL(`../starters/${name}`, import.meta.url));
  return fs.existsSync(packed)
    ? packed
    : fileURLToPath(new URL(`../../../starters/${name}`, import.meta.url));
};

/** Copies the starter's files into `dir`, without what installs and builds made in the repository. */
export const copyStarter = (name: string, dir: string) => {
  const kept = (file: string) => !IGNORED.includes(`${path.basename(file)}/`);
  fs.cpSync(starterDir(name), dir, { recursive: true, filter: kept });
};
