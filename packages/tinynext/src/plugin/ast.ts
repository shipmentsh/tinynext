import { walk } from "estree-walker";

// oxlint-disable-next-line typescript/no-explicit-any
export type Node = { type: string; start: number; end: number; [key: string]: any };

/** TypeScript nodes that hold values. The rest are types. */
const VALUES = /^TS(As|NonNull|Satisfies|TypeAssertion|Instantiation)/;

/** Visits a module's code, without its types. */
export function walkValues(program: unknown, visit: (node: Node, parent: Node | null) => void) {
  walk(program as never, {
    enter(node, parent) {
      if (node.type.startsWith("TS") && !VALUES.test(node.type)) return this.skip();
      visit(node as unknown as Node, parent as unknown as Node | null);
    },
  });
}
