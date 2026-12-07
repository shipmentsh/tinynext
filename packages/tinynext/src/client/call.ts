import type { Action } from "./form.js";

/** The browser's side of a server action: a POST, with what the server bound it to as it was signed. */
export function call(id: string, bound?: string, added: unknown[] = []): Action {
  return Object.assign(
    async (...rest: unknown[]) => {
      const args = [...added, ...rest];
      const form = args.at(-1);
      const isForm = form instanceof FormData;
      let body: BodyInit;
      if (isForm) {
        if (bound || args.length > 1) {
          const copy = new FormData();
          for (const [k, v] of form) copy.append(k, v);
          if (bound) copy.set("$bound", bound);
          if (args.length > 1) copy.set("$args", JSON.stringify(args.slice(0, -1)));
          body = copy;
        } else body = form;
      } else body = JSON.stringify({ bound, args });
      const response = await fetch("/_actions/" + id, {
        method: "POST",
        body,
        headers: { "x-action": "1", ...(!isForm && { "content-type": "application/json" }) },
      });
      // A page from before a deploy calls an action that's gone.
      if (response.status === 410) {
        location.reload();
        return new Promise(() => {});
      }
      if (!response.ok) throw new Error(`Action failed: ${response.status}`);
      const { value, to, reload } = (await response.json()) as {
        value?: unknown;
        to?: string;
        reload?: boolean;
      };
      if (!to && !reload) return value;
      if (to) location.assign(to);
      // It's still this page when only the hash is another.
      if (!to || location.href === new URL(to, location.href).href) location.reload();
      // Leaving the page: nothing after the call should run. Going back must not find it waiting.
      addEventListener("pageshow", ({ persisted }) => persisted && location.reload());
      return new Promise(() => {});
    },
    {
      $action: id,
      $bound: bound,
      $args: added,
      bind: (_: unknown, ...more: unknown[]) => call(id, bound, [...added, ...more]),
    },
  );
}
