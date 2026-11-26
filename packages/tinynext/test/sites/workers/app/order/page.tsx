import { cookies } from "next/headers";
import { Suspense } from "react";

import { remember } from "../contact/actions";

async function Live({ name }: { name: string }) {
  const { size } = await cookies();
  return <p id={name}>{`${name} ${size}`}</p>;
}

let renders = 0;

async function Section({ name, wait }: { name: string; wait: number }) {
  await new Promise((resolve) => setTimeout(resolve, wait));
  return (
    <Suspense fallback={<p id={name}>…</p>}>
      <Live name={name} />
    </Suspense>
  );
}

/** Every other time, the second section takes longer. */
export default function Page() {
  const later = renders++ % 2;
  return (
    <main>
      <Suspense fallback={<p>loading</p>}>
        <Section name="first" wait={later ? 0 : 20} />
        <Section name="second" wait={later ? 20 : 0} />
      </Suspense>
      <form id="bound" action={remember.bind(null, "name", "Cy")}>
        <button>Remember</button>
      </form>
    </main>
  );
}
