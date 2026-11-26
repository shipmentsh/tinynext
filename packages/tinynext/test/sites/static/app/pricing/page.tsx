import type { Metadata } from "next";

import { Close, Dialog } from "@/components/dialog";

import { Counter } from "../../components/counter";
import { Features } from "../../components/features";
import { Theme, Themed } from "../../components/theme";

export const metadata: Metadata = {
  title: "Pricing",
  openGraph: { images: ["/card.png"] },
};

const plans = [{ name: "Free", tag: <em>popular</em> }];

export default function Page() {
  return (
    <main>
      <h1>Pricing</h1>
      <Counter label="A" start={3} />
      <Counter label="B" />
      <Theme>
        <section>
          <h2>Server</h2>
          <Themed />
          <Counter label="inside" />
        </section>
      </Theme>
      <Dialog title="Open">
        <p>
          secret <Counter label="in dialog" />
        </p>
        <Close>
          <em>Close</em> it
        </Close>
      </Dialog>
      <Features items={plans} />
      <table>
        <tbody>
          <Features items={[]} row />
        </tbody>
      </table>
    </main>
  );
}
