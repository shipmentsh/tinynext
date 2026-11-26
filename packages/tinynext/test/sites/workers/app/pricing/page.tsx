import { cookies } from "next/headers";
import { Suspense } from "react";

import { Counter } from "../../components/counter";
import { Dialog } from "../../components/dialog";
import { Menu } from "../../components/menu";
import { Theme, Themed } from "../../components/theme";

export const metadata = { title: "Pricing" };

async function Account() {
  const name = (await cookies()).get("name")?.value ?? "guest";
  return (
    <>
      <p id="account">Hi {name}</p>
      <Menu user={name}>
        <em>server child</em>
      </Menu>
    </>
  );
}

async function Slow() {
  await new Promise((resolve) => setTimeout(resolve, 5));
  return <p id="slow">built, not live</p>;
}

type Search = Promise<{ plan?: string }>;

async function Plan({ search }: { search: Search }) {
  return <p id="plan">plan {(await search).plan ?? "none"}</p>;
}

export default function Page({ searchParams }: { searchParams: Search }) {
  return (
    <main>
      <h1>Pricing</h1>
      <Suspense fallback={<p id="account">…</p>}>
        <Account />
      </Suspense>
      <Suspense fallback={<p id="plan">…</p>}>
        <Plan search={searchParams} />
      </Suspense>
      <Suspense fallback={<p>loading</p>}>
        <Slow />
      </Suspense>
      <Counter label="A" start={3} />
      <Theme>
        <section>
          <Themed />
          <Counter label="inside" />
        </section>
      </Theme>
      <Dialog title="Open">
        <Counter label="in dialog" />
      </Dialog>
    </main>
  );
}
