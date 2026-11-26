#!/usr/bin/env node
import { intro, log, note, outro } from "@clack/prompts";

import { args } from "./args.ts";
import { ask } from "./ask.ts";
import { copy } from "./copy.ts";
import { install, nextSteps } from "./install.ts";
import { makeSite } from "./make.ts";
import { stop } from "./ui.ts";

async function create() {
  const { values, positionals } = args();
  if (values.help) return void process.stdout.write(copy.help);

  intro(copy.intro);
  const site = await ask(positionals[0], values.workers);
  makeSite(site);
  log.success(copy.made(site.folder, site.workers));
  if (values.install) install(site.dir, site.folder);
  note(nextSteps(site.dir, values.install), copy.next);
  outro(copy.outro);
}

await create().catch((error: unknown) =>
  stop(error instanceof Error ? error.message : String(error)),
);
