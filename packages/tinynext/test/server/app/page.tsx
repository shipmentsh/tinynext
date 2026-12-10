export default function Page() {
  return (
    <main>
      <h1>Home</h1>
      <p id="data">null, {process.env.GREETING}</p>
    </main>
  );
}
