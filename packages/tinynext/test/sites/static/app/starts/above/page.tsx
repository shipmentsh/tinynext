import { Plain } from "@/components/plain";

export default function Page() {
  return (
    <main>
      <Plain id="above" />
      <div style={{ height: "300vh" }} />
      <Plain id="below" />
    </main>
  );
}
