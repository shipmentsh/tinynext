import { cookies, headers } from "next/headers";
import { Suspense } from "react";

import { remake } from "./actions";

export const revalidate = 2;

async function Visitor() {
  const name = (await cookies()).get("name")?.value;
  return (
    <p id="visitor">
      {name} {(await headers()).get("x-middleware")}
    </p>
  );
}

export default function Page() {
  return (
    <>
      <p id="made">{Date.now()}</p>
      <form action={remake}>
        <button id="remake">Make it again</button>
      </form>
      <Suspense fallback={<p id="visitor">someone</p>}>
        <Visitor />
      </Suspense>
    </>
  );
}
