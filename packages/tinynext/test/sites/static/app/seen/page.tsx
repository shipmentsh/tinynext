import { Seen } from "@/components/seen";
import { Later } from "@/components/waiting";

export default function Page() {
  return (
    <main>
      <Later id="first" />
      <Seen />
    </main>
  );
}
