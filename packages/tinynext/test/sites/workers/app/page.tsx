import { env } from "cloudflare:workers";

async function Data() {
  return (
    <p id="data">
      {String(await env.POSTS.get("missing"))}, {env.GREETING}
    </p>
  );
}

export default function Page() {
  return (
    <main>
      <h1>Home</h1>
      <Data />
    </main>
  );
}
