import { Later, Opener } from "@/components/waiting";

export default function Page() {
  return (
    <main>
      <Later id="first" />
      <Later id="second" />
      <Opener />
    </main>
  );
}
