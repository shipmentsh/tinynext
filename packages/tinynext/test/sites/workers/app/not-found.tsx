import { cookies } from "next/headers";
import { Suspense } from "react";

async function Who() {
  return <p id="who">{(await cookies()).get("name")?.value ?? "nobody"}</p>;
}

export default function NotFound() {
  return (
    <>
      <h1>Nothing here</h1>
      <Suspense fallback={<p id="who">…</p>}>
        <Who />
      </Suspense>
    </>
  );
}
