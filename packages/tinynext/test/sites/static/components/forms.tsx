"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const text = (form: FormData, name: string) => form.get(name) as string;

function Status() {
  const { pending, data } = useFormStatus();
  return <p id="status">{pending ? `sending ${text(data, "word")}` : "ready"}</p>;
}

export function Forms() {
  const form = useRef<HTMLFormElement>(null);
  const [done, setDone] = useState("");
  const [words, dispatch, pending] = useActionState(async (all: string, form: FormData) => {
    await wait(200);
    return all + text(form, "word") + (text(form, "via") ?? "");
  }, "");
  const [starting, start] = useTransition();
  return (
    <>
      <form id="buttons" ref={form} action={(form) => setDone("saved " + text(form, "word"))}>
        <input name="word" defaultValue="a" />
        <button id="save">save</button>
        <button id="draft" formAction={(form) => setDone("draft " + text(form, "word"))}>
          draft
        </button>
      </form>
      <button id="fill" onClick={() => form.current!.word.setAttribute("value", form.current!.id)}>
        fill
      </button>
      <p id="done">{done}</p>
      <form id="state-form">
        <input name="word" defaultValue="b" />
        <button id="dispatch" name="via" value="!" formAction={dispatch}>
          {words || "dispatch"} {String(pending)}
        </button>
        <Status />
      </form>
      <button
        id="start"
        onClick={() =>
          start(() => {
            const form = new FormData();
            form.set("word", "c");
            dispatch(form);
          })
        }
      >
        {starting ? "starting" : "start"}
      </button>
    </>
  );
}
