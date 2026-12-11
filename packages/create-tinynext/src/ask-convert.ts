import { confirm, log } from "@clack/prompts";

import { hasChanges, serverReason, targetOf, type Kind, type Target } from "./convert.ts";
import { copy } from "./copy.ts";
import { asked, interactive, stop } from "./ui.ts";

/** Whether to change the Next.js site in `dir`, and where it will run. */
export const askConvert = async (
  dir: string,
  kind: Kind,
  workers: boolean | undefined,
): Promise<Target> => {
  if (hasChanges(dir)) {
    if (!interactive) stop(copy.convert.changes);
    if (!asked(await confirm({ message: copy.convert.changesAsk, initialValue: false })))
      stop(copy.convert.changes);
  } else if (interactive && !asked(await confirm({ message: copy.convert.ask(kind) })))
    stop(copy.cancelled);

  const known = targetOf(dir, kind);
  if (known) return known;
  const reason = serverReason(dir);
  if (reason) log.info(copy.convert.server(reason));
  const onWorkers =
    workers ??
    (interactive && asked(await confirm({ message: copy.workers, initialValue: false })));
  return onWorkers ? "workers" : reason ? "server" : "static";
};
