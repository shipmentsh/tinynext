import { Idle } from "@/components/idle";
import { Plain } from "@/components/plain";
import { Seen } from "@/components/seen";
import { Later } from "@/components/waiting";

export default function Page() {
  return (
    <main>
      <Plain id="above" />
      <Idle />
      <Later id="used" />
      <Seen />
    </main>
  );
}
