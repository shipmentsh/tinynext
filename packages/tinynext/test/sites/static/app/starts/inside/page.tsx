import { Frame } from "@/components/frame";
import { Inside } from "@/components/inside";
import { Plain } from "@/components/plain";
import { Shown } from "@/components/shown";
import { Unopened } from "@/components/unopened";

export default function Page() {
  return (
    <main>
      <Frame
        twice={<Inside id="copy" />}
        panel={<Shown />}
        part={<Inside id="parted" />}
        closed={<Unopened />}
      >
        <p>before</p>
        <Inside id="inside">
          <b>text</b>
          <Plain id="deep" />
        </Inside>
      </Frame>
    </main>
  );
}
