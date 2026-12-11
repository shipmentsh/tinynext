"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

import { jump, remove, save } from "../app/fields/actions";

export function Box({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  return (
    <section>
      <button id="box" onClick={() => setCount(count + 1)}>
        box {count}
      </button>
      {children}
    </section>
  );
}

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button id="save" disabled={pending}>
      {pending ? "saving" : "save"}
    </button>
  );
}

export function Fields() {
  return (
    <form id="fields" action={save.bind(null, 7)}>
      <input name="text" defaultValue="own" />
      <Submit />
      <button id="remove" formAction={remove}>
        remove
      </button>
    </form>
  );
}

export function Jump() {
  return (
    <form action={jump}>
      <button id="jump">jump</button>
    </form>
  );
}
