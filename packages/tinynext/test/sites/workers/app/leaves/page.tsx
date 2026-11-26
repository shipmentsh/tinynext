import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

async function Part() {
  await cookies();
  redirect("/about");
  return null;
}

export default function Page() {
  return (
    <main>
      <h1>Leaves</h1>
      <Suspense fallback={<p>One moment</p>}>
        <Part />
      </Suspense>
    </main>
  );
}
