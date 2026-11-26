import { cookies } from "next/headers";
import { Suspense } from "react";

async function Name() {
  return <b id="shared">{(await cookies()).get("name")?.value ?? "nobody"}</b>;
}

const name = <Name />;

export default function Page() {
  return <Suspense fallback="…">{name}</Suspense>;
}
