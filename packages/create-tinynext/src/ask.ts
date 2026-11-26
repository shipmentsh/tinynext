import path from "node:path";

import { confirm, text } from "@clack/prompts";

import { copy } from "./copy.ts";
import { asked, interactive, isEmpty, stop } from "./ui.ts";

/** The folder named on the command line, or asked for. */
const askFolder = async (given: string | undefined) => {
  const { message, fallback } = copy.folder;
  const folder =
    given ??
    (interactive
      ? asked(await text({ message, placeholder: fallback, defaultValue: fallback }))
      : fallback);
  const dir = path.resolve(folder);
  // npm and Cloudflare both take this name.
  const name = path.basename(dir).toLowerCase().replaceAll(/[._]/g, "-");
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) stop(copy.errors.name);
  if (!isEmpty(dir)) stop(copy.errors.notEmpty(folder));
  return { folder, dir, name };
};

const askWorkers = async (given: boolean | undefined) =>
  given ?? (interactive && asked(await confirm({ message: copy.workers, initialValue: false })));

export type Site = Awaited<ReturnType<typeof ask>>;

/** What to make: from the command line, or asked for what it leaves out. */
export const ask = async (folder: string | undefined, workers: boolean | undefined) => ({
  ...(await askFolder(folder)),
  workers: await askWorkers(workers),
});
