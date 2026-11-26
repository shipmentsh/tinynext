import { cookies } from "next/headers";
import { Suspense } from "react";

import { Adder } from "../../components/adder";
import { CheckForm } from "../../components/form";
import { name, remember, send } from "./actions";

async function Name() {
  return <p id="name">{(await cookies()).get("name")?.value ?? "nobody"}</p>;
}

export default function Page() {
  return (
    <main>
      <form id="send-form" action={send}>
        <input name="email" />
        <button id="send">Send</button>
        <button id="color" formAction={remember.bind(null, "color", "red & blue")}>
          Remember
        </button>
      </form>
      <Adder />
      <CheckForm action={name} />
      <Suspense fallback={<p id="name">…</p>}>
        <Name />
      </Suspense>
    </main>
  );
}
