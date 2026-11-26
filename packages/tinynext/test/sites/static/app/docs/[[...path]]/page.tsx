export const generateStaticParams = () => [{}, { path: ["a"] }, { path: ["a", "b"] }];

export default async function Page({ params }: { params: Promise<{ path?: string[] }> }) {
  return <h1>docs {(await params).path?.join(" > ") ?? "home"}</h1>;
}
