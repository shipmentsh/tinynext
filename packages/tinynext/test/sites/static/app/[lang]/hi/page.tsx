export default async function Page({ params }: { params: Promise<{ lang: string }> }) {
  return <h1>hi {(await params).lang}</h1>;
}
