import type { Rollup } from "vite";

type Group = Exclude<
  NonNullable<Exclude<Rollup.OutputOptions["codeSplitting"], boolean>>["groups"],
  undefined
>[number];
type Context = Parameters<Extract<Group["name"], (...args: any) => unknown>>[1];

/** Of what isn't needed at the start, how much a few client components have to share for a file of its own, as source. */
const SMALL = 8000;

/** What the browser fetches with a module: what it imports, and what those do. */
function reach(from: string[], imports: (id: string) => string[]) {
  const found = new Set(from);
  for (const id of found) for (const one of imports(id)) found.add(one);
  return found;
}

/**
 * Joins the small files the bundler would make of code that client components share, one for each
 * mix of them. A page's scripts all need what they start with, so that's one file for each mix of
 * pages. Of the rest, which is fetched for some client components, only small parts are joined, so
 * that none brings a large library another one uses.
 *
 * Two files can't need each other, or one runs before what it needs is there. So this only joins
 * what it knows all users of, which leaves the bundler what comes through a file that only exports
 * others' parts: that isn't in the site itself, and doesn't say which parts are used.
 */
export function joined(): Group {
  const all: string[] = [];
  let names: Map<string, string> | undefined;

  function plan(context: Context) {
    const infos = new Map(
      all.map((id) => {
        const { isEntry, importedIds, dynamicallyImportedIds, code } = context.getModuleInfo(id)!;
        const size = code?.length ?? 0;
        return [id, { isEntry, importedIds, dynamicallyImportedIds, size }];
      }),
    );
    const known = (ids: string[] = []) => ids.filter((id) => infos.has(id));
    const everyImport = (id: string) => [...(context.getModuleInfo(id)?.importedIds ?? [])];
    const gone = [...reach(all, everyImport)].filter((id) => !infos.has(id));
    const unsure = reach(gone, everyImport);
    const imports = (id: string) => known(infos.get(id)?.importedIds);
    /** The numbers of the scripts that start with each module, and of those that could fetch it. */
    const first = new Map<string, number[]>();
    const later = new Map<string, number[]>();
    /** The client components, or others behind an `import()`, that need each. */
    const users = new Map<string, string[]>();
    const add = <T>(to: Map<string, T[]>, id: string, one: T) => {
      const list = to.get(id);
      if (list) list.push(one);
      else to.set(id, [one]);
    };
    const lazy = new Set<string>();
    for (const [index, entry] of all.filter((id) => infos.get(id)!.isEntry).entries()) {
      const start = reach([entry], imports);
      for (const id of start) add(first, id, index);
      const every = reach([entry], (id) => [
        ...imports(id),
        ...known(infos.get(id)?.dynamicallyImportedIds),
      ]);
      for (const id of every) {
        if (!start.has(id)) add(later, id, index);
        for (const one of known(infos.get(id)!.dynamicallyImportedIds)) lazy.add(one);
      }
    }
    for (const one of lazy) for (const id of reach([one], imports)) add(users, id, one);

    const sizes = new Map<string, number>();
    const mix = (id: string) => users.get(id)!.join();
    const shared = all.filter(
      (id) => !unsure.has(id) && !first.has(id) && (users.get(id)?.length ?? 0) > 1,
    );
    // One that's fetched itself has its own file too.
    for (const id of shared)
      sizes.set(
        mix(id),
        (sizes.get(mix(id)) ?? 0) + (lazy.has(id) ? Infinity : infos.get(id)!.size),
      );
    const isLarge = (id: string) => sizes.get(mix(id))! > SMALL;
    // How many large ones are above each: what's above one isn't joined with what's below it.
    const depths = new Map<string, number>();
    const large = [...new Set(shared.filter(isLarge).map(mix))];
    for (const one of large) {
      const own = shared.filter((id) => mix(id) === one);
      for (const id of reach(own, imports)) depths.set(id, (depths.get(id) ?? 0) + 1);
    }
    names = new Map();
    for (const [id, starting] of first)
      if (!unsure.has(id) && !infos.get(id)!.isEntry && (starting.length > 1 || users.has(id)))
        names.set(id, `first-${starting.join("-")}`);
    for (const id of shared)
      names.set(
        id,
        isLarge(id)
          ? `large-${large.indexOf(mix(id))}`
          : `shared-${later.get(id)!.join("-")}-${depths.get(id) ?? 0}`,
      );
  }

  return {
    debugName: "joined",
    test: (id) => all.push(id) > 0,
    name(id, context) {
      if (!names) plan(context);
      return names!.get(id) ?? null;
    },
    includeDependenciesRecursively: false,
  };
}
