import { log } from "@clack/prompts";

import { copy } from "./copy.ts";
import { firstSteps, runInstall, manager } from "./manager.ts";
import { stop } from "./ui.ts";

export const install = (dir: string, folder: string) => {
  log.step(copy.installing);
  if (!runInstall(dir)) stop(copy.errors.install(folder));
};

/** What to type next. */
export const nextSteps = (dir: string, installed: boolean) =>
  [...firstSteps(dir, installed), `${manager} run dev`].join("\n");
