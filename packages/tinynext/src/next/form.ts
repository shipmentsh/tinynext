import { h } from "preact";
import type { FormHTMLAttributes, ReactElement, Ref } from "react";

export interface FormProps extends Omit<FormHTMLAttributes<HTMLFormElement>, "action"> {
  action: string | ((form: FormData) => unknown);
  prefetch?: boolean | null;
  replace?: boolean;
  scroll?: boolean;
  ref?: Ref<HTMLFormElement>;
}

/** A form. With a string, it's a GET that loads that page with the fields as its search params. */
export default function Form({ prefetch: _p, replace: _r, scroll: _s, ...rest }: FormProps) {
  return h("form", rest as object) as ReactElement;
}
