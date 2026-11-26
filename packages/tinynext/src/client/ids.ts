import { h } from "preact";
import type { ComponentType } from "preact";

interface Props {
  $: { index: number; of: ComponentType<any> };
}

/** Where useId counts from, the same in the browser as on the server. Preact reads it from either. */
export function Ids(this: any, { $: { index, of }, ...props }: Props) {
  this.__m ||= this.__v.__m = [index + 1, 0];
  return h(of, props);
}
