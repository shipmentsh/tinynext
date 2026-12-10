import { Noted, Plain } from "@/components/plain";

export default function Page() {
  return (
    <main>
      <Plain id="above" />
      <Noted id="noted" />
      <div hidden>
        <Plain id="closed" />
      </div>
    </main>
  );
}
