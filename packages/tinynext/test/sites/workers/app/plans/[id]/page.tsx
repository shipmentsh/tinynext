import { cookies } from "next/headers";
import { Suspense } from "react";

export const generateStaticParams = () => [{ id: "a" }];

async function Size() {
  return <p>{(await cookies()).size}</p>;
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main>
      <h1>plan {(await params).id}</h1>
      <Suspense fallback={<p>…</p>}>
        <Size />
      </Suspense>
    </main>
  );
}
