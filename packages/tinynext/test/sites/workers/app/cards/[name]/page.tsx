import { cookies } from "next/headers";

export const metadata = { openGraph: { title: "Card" } };

export default async function Page({ params }: PageProps<"/cards/[name]">) {
  const { name } = await params;
  return (
    <h1>
      {name} {(await cookies()).get("name")?.value}
    </h1>
  );
}
