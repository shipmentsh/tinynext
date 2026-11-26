import { connection } from "next/server";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  return <h1>list {(await params).id}</h1>;
}
