import { createRequire } from "node:module";
import path from "node:path";

/**
 * The tsconfig's `@/*`-like paths as aliases, for what Vite maps only with those:
 * `import(`@/posts/${name}.ts`)`.
 */
export async function pathAliases(root: string) {
  // Rolldown's reader, which Vite+ has under vite/ and Vite has as a package.
  const { resolveTsconfig }: typeof import("vite/rolldown/experimental") =
    await import("vite/rolldown/experimental").catch(
      () => import(createRequire(import.meta.resolve("vite")).resolve("rolldown/experimental")),
    );
  const paths: Record<string, string[]> =
    resolveTsconfig(path.join(root, "index.ts"))?.tsconfig.compilerOptions?.paths ?? {};
  return Object.entries(paths)
    .filter(([key, to]) => key.endsWith("/*") && to.length === 1 && to[0]!.endsWith("/*"))
    .map(([key, to]) => ({ find: key.slice(0, -2), replacement: to[0]!.slice(0, -2) }))
    .sort((a, b) => b.find.length - a.find.length);
}
