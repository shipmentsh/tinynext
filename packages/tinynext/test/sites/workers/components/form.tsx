"use client";

import { useActionState, useOptimistic } from "react";
import { useFormStatus } from "react-dom";

import { check } from "../app/contact/actions";

function Submit() {
  const { pending } = useFormStatus();
  return <button id="check">{pending ? "sending" : "check"}</button>;
}

export function CheckForm({ action }: { action: (form: FormData) => Promise<void> }) {
  const [state, dispatch, pending] = useActionState(check, { tries: 0, message: "" });
  const [tries, setTries] = useOptimistic(state.tries);
  return (
    <>
      <form
        id="check-form"
        action={(form) => {
          setTries(state.tries + 1);
          dispatch(form);
        }}
      >
        <input name="email" id="check-email" />
        <Submit />
        <p id="state">
          {state.message} {tries} {String(pending)}
        </p>
      </form>
      <form id="state-form" action={dispatch}>
        <input name="email" />
        <button id="dispatch">dispatch</button>
      </form>
      <form id="name-form" action={action}>
        <input name="name" />
        <button id="rename">rename</button>
      </form>
    </>
  );
}
