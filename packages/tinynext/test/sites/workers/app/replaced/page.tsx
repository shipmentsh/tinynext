import { cookies } from "next/headers";
import { Suspense } from "react";

import { Lazy } from "../../components/lazy";

async function Live() {
  return <p id="live">{(await cookies()).get("name")?.value ?? "guest"}</p>;
}

export default function Page() {
  return (
    <main style={{ paddingTop: "300vh" }}>
      <Suspense fallback={<Lazy />}>
        <Live />
      </Suspense>
      <Lazy />
    </main>
  );
}
