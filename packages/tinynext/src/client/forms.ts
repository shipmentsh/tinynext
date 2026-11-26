import { options } from "preact";
import type { FunctionComponent, VNode } from "preact";

import { ActionForm, FORM, isAction } from "./form.js";

/** Lets a form or its button take a function as its action, as React does. */
const previous = options.vnode;
options.vnode = (vnode: VNode) => {
  const { type, key } = vnode;
  const props = vnode.props as Record<string, unknown>;
  const { formAction: action } = props;
  if (type === "form" && key !== FORM) {
    vnode.type = ActionForm as FunctionComponent;
    // A component's ref is one of its props.
    Object.assign(vnode, { props: { ...props, ref: vnode.ref }, ref: null });
  }
  if (typeof type === "string" && isAction(action)) {
    delete props.formAction;
    props.onformaction = ({ detail }: CustomEvent) => {
      detail.action = action;
    };
  }
  previous?.(vnode);
};
