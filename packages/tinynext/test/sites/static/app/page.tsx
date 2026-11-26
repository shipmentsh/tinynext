import logo from "../components/logo.svg";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function Slow() {
  await wait(5);
  return <p id="slow">built</p>;
}

export default async function Page() {
  return (
    <main>
      <h1>Home</h1>
      <Slow />
      <img id="logo" src={logo.src} alt="Logo" width={10} height={10} />
      <p id="env">{process.env.GREETING}</p>
    </main>
  );
}
