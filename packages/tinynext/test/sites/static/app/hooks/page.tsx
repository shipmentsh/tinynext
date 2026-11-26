import dynamic from "next/dynamic";
import Form from "next/form";
import Script from "next/script";

import { Forms } from "../../components/forms";
import { Hooks } from "../../components/hooks";

const Later = dynamic(() => import("../../components/counter").then((all) => all.Counter));

export default function Page() {
  return (
    <main>
      <Hooks />
      <Forms />
      <Later label="Later" />
      <Form action="/hooks" replace>
        <input id="search" name="q" />
      </Form>
      <Script src="/later.js" strategy="lazyOnload" />
      <Script id="inline">{`window.inline = 1`}</Script>
    </main>
  );
}
