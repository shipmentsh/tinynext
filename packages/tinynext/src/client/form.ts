import { createContext, h } from "preact";
import type { ComponentChildren } from "preact";
import { useCallback, useContext, useRef, useState } from "preact/hooks";

export interface Action {
  (...args: unknown[]): unknown;
  /** The server action's id, or none for a function in the browser. */
  $action?: string;
  /** What the server bound it to, signed. */
  $bound?: string;
  /** Arguments bound in the browser, sent along by a form without JavaScript. */
  $args?: unknown[];
}

export const isAction = (value: unknown): value is Action => typeof value === "function";

type Work = () => unknown;
const isAsync = (work: unknown): work is Promise<unknown> => work instanceof Promise;

interface Running {
  undos: (() => void)[];
  dispatched: Promise<void>[];
}
let running: Running | undefined;

/** Runs an action with what it dispatches, then undoes what useOptimistic showed for it. */
function act<T>(action: () => T | Promise<T>): T | Promise<T> {
  const before = running;
  const own: Running = (running = { undos: [], dispatched: [] });
  const done = () => own.undos.forEach((undo) => undo());
  let work: T | Promise<T> | undefined;
  try {
    const result = action();
    work = own.dispatched[0]
      ? Promise.all([result, ...own.dispatched]).then(([value]) => value as T)
      : result;
    return work;
  } finally {
    running = before;
    if (isAsync(work)) void work.then(done, done);
    else done();
  }
}

/** Preact renders at once, so a transition is the update itself. One that's async is pending until it's done. */
export const startTransition = (update: Work) => void (async () => act(update))();

export function useTransition(): [boolean, (update: Work) => void] {
  const [pending, setPending] = useState(0);
  const start = useCallback((update: Work) => {
    const work = act(update);
    if (!isAsync(work)) return;
    setPending((count) => count + 1);
    void work.finally(() => setPending((count) => count - 1));
  }, []);
  return [pending > 0, start];
}

const Status = createContext<FormData | null>(null);

interface ActionFormProps extends Record<string, unknown> {
  action?: Action | string;
  onSubmit?: (event: SubmitEvent) => void;
  children?: ComponentChildren;
}

/** A form's own element, which isn't another ActionForm. */
export const FORM = "$form";

/** A form whose action, or whose button's, is a function. Without JavaScript it's a normal POST. */
export function ActionForm({ action, onSubmit, children, ...rest }: ActionFormProps) {
  const [data, setData] = useState<FormData | null>(null);
  const { $action, $bound, $args = [] }: Partial<Action> = isAction(action) ? action : {};

  async function submit(event: SubmitEvent) {
    onSubmit?.(event);
    const { submitter } = event;
    const chosen = { action };
    // Its button answers with its own.
    submitter?.dispatchEvent(new CustomEvent("formaction", { detail: chosen }));
    const { action: run } = chosen;
    if (event.defaultPrevented || !isAction(run)) return;
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const body = new FormData(form, submitter);
    // Those of the form's own action, for when there's no JavaScript.
    body.delete("$bound");
    body.delete("$args");
    setData(body);
    try {
      await act(() => run(body));
      form.reset();
    } finally {
      setData(null);
    }
  }

  return h(
    "form",
    {
      ...rest,
      key: FORM,
      ...(!isAction(action) && { action }),
      ...($action && {
        action: "/_actions/" + $action,
        method: "post",
        enctype: "multipart/form-data",
      }),
      onSubmit: submit,
    },
    h(
      Status.Provider,
      { value: data },
      $bound && h("input", { type: "hidden", name: "$bound", value: $bound }),
      $args.length > 0 &&
        h("input", { type: "hidden", name: "$args", value: JSON.stringify($args) }),
      children,
    ),
  );
}

/** Resets a form once the action is done. */
export function requestFormReset(form: HTMLFormElement) {
  const reset = () => form.reset();
  if (running) running.undos.push(reset);
  else reset();
}

export function useFormStatus() {
  const data = useContext(Status);
  return { pending: !!data, data, method: data ? "post" : null, action: null };
}

export function useActionState<S, P = FormData>(
  action: (state: S, payload: P) => S | Promise<S>,
  initial: S,
): [S, (payload: P) => void, boolean] {
  const [state, setState] = useState<S>(initial);
  const [pending, setPending] = useState(0);
  const latest = useRef<Promise<S>>(Promise.resolve(initial));
  const current = useRef(action);
  current.current = action;

  // One function for the component's life, as React has.
  const [dispatch] = useState(() => (payload: P) => {
    const work = (async () => {
      setPending((count) => count + 1);
      try {
        const before = latest.current;
        const result = before.then((state) => act(() => current.current(state, payload)));
        latest.current = result.catch(() => before);
        setState(await result);
      } finally {
        setPending((count) => count - 1);
      }
    })();
    running?.dispatched.push(work);
  });
  const { $action: id, $bound, $args = [] } = action as Action;
  if (id) Object.assign(dispatch, { $action: id, $bound, $args: [...$args, state] });
  return [state, dispatch, pending > 0];
}

export function useOptimistic<S, U = S>(
  state: S,
  update: (state: S, value: U) => S = (_, value) => value as unknown as S,
): [S, (value: U) => void] {
  const [values, setValues] = useState<{ value: U }[]>([]);
  const show = useCallback((value: U) => {
    const own = { value };
    setValues((all) => [...all, own]);
    const undo = () => setValues((all) => all.filter((other) => other !== own));
    // Outside an action, as in React, it's gone once the update is.
    if (running) running.undos.push(undo);
    else queueMicrotask(undo);
  }, []);
  return [values.reduce((shown, { value }) => update(shown, value), state), show];
}
