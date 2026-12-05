import path from "node:path";

import { confirm, text } from "@clack/prompts";

import { copy } from "./copy.ts";
import { asked, interactive, isEmpty, stop } from "./ui.ts";

// npm and Cloudflare both take this name.
const nameOf = (dir: string) => path.basename(dir).toLowerCase().replaceAll(/[._]/g, "-");

/** Why the site can't be made in `folder`, if it can't. */
const problem = (folder: string) => {
  const dir = path.resolve(folder);
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(nameOf(dir))) return copy.errors.name;
  if (!isEmpty(dir)) return copy.errors.notEmpty(folder);
};

/** The folder named on the command line, or asked for until it works. */
const askFolder = async (given: string | undefined) => {
  const { message, fallback } = copy.folder;
  const folder =
    given ??
    (interactive
      ? asked(
          await text({
            message,
            placeholder: fallback,
            defaultValue: fallback,
            validate: (value) => problem(value || fallback),
          }),
        )
      : fallback);
  const error = problem(folder);
  if (error) stop(error);
  const dir = path.resolve(folder);
  return { folder, dir, name: nameOf(dir) };
};

const askWorkers = async (given: boolean | undefined) =>
  given ?? (interactive && asked(await confirm({ message: copy.workers, initialValue: false })));

export type Site = Awaited<ReturnType<typeof ask>>;

/** What to make: from the command line, or asked for what it leaves out. */
export const ask = async (folder: string | undefined, workers: boolean | undefined) => ({
  ...(await askFolder(folder)),
  workers: await askWorkers(workers),
});
