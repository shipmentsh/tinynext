#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [command, dir = "dist"] = process.argv.slice(2);

if (command !== "start") {
  console.error("Usage: tinynext start [outDir]");
  process.exit(1);
}

const entry = path.resolve(dir, "server/index.js");
if (!fs.existsSync(entry)) {
  console.error(
    `tinynext: ${path.relative(process.cwd(), entry)} not found. Build with tinynext({ server: true }) first.`,
  );
  process.exit(1);
}

await import(pathToFileURL(entry).href);
