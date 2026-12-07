import { options } from "preact";
import { useRef } from "preact/hooks";

import { ActionForm, isAction } from "../client/form.js";
import { toRaw } from "../document.js";
import { forHead, isHead } from "./head.js";
import { Inside, parts } from "./islands.js";
import { maybeStore } from "./store.js";

type Props = Record<string, unknown>;

interface Rendering {
  type: unknown;
  props: Props;
  __?: Rendering;
}

function above(vnode: Rendering | undefined, ...types: unknown[]): Rendering | undefined {
  return !vnode || types.includes(vnode.type) ? vnode : above(vnode.__, ...types);
}

const inClient = (parent: Rendering | undefined) =>
  above(parent, Inside.Provider)?.props.value === true;

/** Whether its select has it as its value: an option's is its text, if it has no other. */
function isChosen({ value, children }: Props, parent: Rendering | undefined) {
  const select = above(parent, "select")?.props;
  const chosen = [select?.value ?? select?.defaultValue ?? []].flat() as string[];
  const own = (value ?? [children].flat().join("")) as string;
  return chosen.some((one) => String(one) === String(own));
}

const URLS = ["href", "src", "action", "formAction", "xlinkHref"];

/** Whether the browser would run it, as in React. It leaves out what's before it, and tabs and line breaks. */
const isCode = (url: unknown) =>
  /^javascript:/i.test(`${url as string}`.replace(/^[\0- ]+|[\t\n\r]/g, ""));

/** An element's props, where React writes its HTML otherwise than Preact does. */
function toHtml(type: string, props: Props, parent: Rendering | undefined): Props {
  const { formAction, children } = props;
  if (isAction(formAction)) {
    const { $action, $bound, $args = [] } = formAction;
    if ($action) {
      const sent = new URLSearchParams({
        ...($bound && { $bound }),
        ...($args.length && { $args: JSON.stringify($args) }),
      });
      return {
        ...props,
        formAction: `/_actions/${$action}${sent.size ? `?${sent}` : ""}`,
        formMethod: "post",
        formEncType: "multipart/form-data",
      };
    }
    if (!inClient(parent))
      throw new Error(`A <${type} formAction> in a server component needs a server action.`);
  }
  // A handler in a server component would never run.
  if (parent?.type !== ActionForm)
    for (const name in props)
      if (/^on[A-Z]/.test(name) && typeof props[name] === "function" && !inClient(parent))
        throw new Error(`<${type} ${name}> needs a component in a file with "use client".`);
  for (const name of URLS)
    if (name in props && typeof props[name] !== "function" && isCode(props[name]))
      props = { ...props, [name]: "javascript:throw new Error('A javascript: URL was blocked.')" };
  if (type === "option" && isChosen(props, parent)) return { ...props, selected: true };
  if ((type === "style" || type === "script") && typeof children === "string")
    props = {
      ...props,
      children: undefined,
      dangerouslySetInnerHTML: { __html: toRaw(type, children) },
    };
  const moves =
    isHead(type, props) &&
    !maybeStore()?.part &&
    !inClient(parent) &&
    !above(parent, "svg", "noscript");
  return moves ? forHead(props, type === "style") : props;
}

/** What an element was made with, since a constant is rendered more than once. */
const made = new WeakMap<Rendering, Props>();

/** The hooks a server component can't have, by Preact's number for them. */
const CLIENT_HOOKS = ["", "useState", "useReducer", "useEffect", "useLayoutEffect"];

interface Hooks {
  __b?: (vnode: Rendering) => void;
  __h?: (component: { __v: Rendering }, index: number, type: number) => void;
}

const hooks = options as Hooks;
const { __h: hook } = hooks;
let failed = false;
hooks.__h = (component, index, type) => {
  hook?.(component, index, type);
  const name = CLIENT_HOOKS[type];
  const { type: own, __: parent } = component.__v;
  if (failed || !name || own === ActionForm || inClient(parent)) return;
  // Preact has this hook as the current one until the next.
  failed = true;
  try {
    useRef(null);
  } catch {}
  failed = false;
  const { displayName, name: shown } = own as { displayName?: string; name: string };
  throw new Error(`<${displayName ?? shown}> uses ${name}, so it needs a file with "use client".`);
};

const { __b: before } = hooks;
hooks.__b = (vnode) => {
  const part = typeof vnode.type === "function" && parts.get(vnode.type);
  if (part && !inClient(vnode.__))
    throw new Error(
      `Cannot access ${part} on the server. You cannot dot into a client module from a server component. You can only pass the imported name through.`,
    );
  if (typeof vnode.type === "string") {
    const props = made.get(vnode) ?? vnode.props;
    vnode.props = toHtml(vnode.type, props, vnode.__);
    if (vnode.props !== props) made.set(vnode, props);
  }
  before?.(vnode);
};
