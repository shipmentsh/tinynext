import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { Breaks } from "../../../components/breaks";
import { Counter } from "../../../components/counter";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `User ${(await params).id}` };
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  if (id === "none") notFound();
  if (id === "old") redirect("/pricing");
  if (id === "bad") throw new Error("bad user");
  return (
    <main>
      <p id="user">user {id}</p>
      <Counter label="server" start={7} />
      <Breaks />
    </main>
  );
}
