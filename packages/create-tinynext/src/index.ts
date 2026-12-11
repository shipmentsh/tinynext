#!/usr/bin/env node
import path from "node:path";

import { intro, log, note, outro } from "@clack/prompts";

import { args } from "./args.ts";
import { askConvert } from "./ask-convert.ts";
import { ask } from "./ask.ts";
import { cantConvert, convert, kindOf } from "./convert.ts";
import { copy } from "./copy.ts";
import { install, nextSteps } from "./install.ts";
import { makeSite } from "./make.ts";
import { useManagerOf } from "./manager.ts";
import { stop } from "./ui.ts";

async function create() {
  const { values, positionals } = args();
  if (values.help) return void process.stdout.write(copy.help);

  intro(copy.intro);
  const [given] = positionals;
  const dir = path.resolve(given ?? ".");
  const kind = kindOf(dir);
  if (kind) {
    const cant = cantConvert(dir, kind);
    if (cant) stop(cant);
    useManagerOf(dir);
    const target = await askConvert(dir, kind, values.workers);
    const left = convert(dir, target, kind);
    log.success(copy.converted(given ?? ".", target));
    for (const item of left) log.warn(item);
    if (values.install) install(dir, given ?? ".");
    note(nextSteps(dir, values.install), copy.next);
    return outro(left.length ? copy.convertedLeft : copy.outro);
  }
  const site = await ask(given, values.workers);
  makeSite(site);
  log.success(copy.made(site.folder, site.workers));
  if (values.install) install(site.dir, site.folder);
  note(nextSteps(site.dir, values.install), copy.next);
  outro(copy.outro);
}

await create().catch((error: unknown) =>
  stop(error instanceof Error ? error.message : String(error)),
);
