"use client";

import dynamic from "next/dynamic";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import Script from "next/script";
import { startTransition, useEffect, useOptimistic, useRef, useState } from "react";

const Chart = dynamic(() => import("./chart"));
const Browser = dynamic(() => import("./chart").then((m) => m.Width), {
  ssr: false,
  loading: () => <i>loading</i>,
});

export function Hooks() {
  const pathname = usePathname();
  const search = useSearchParams();
  const params = useParams<{ slug?: string }>();
  const router = useRouter();
  const [text, setText] = useState("");
  const [doubled, setDoubled] = useState(0);
  const [focused, setFocused] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [items, addItem] = useOptimistic(saved, (all, item: string) => [...all, item]);
  const save = (item: string, ms: number) =>
    startTransition(async () => {
      addItem(item);
      await new Promise((resolve) => setTimeout(resolve, ms));
      setSaved((all) => [...all, item]);
    });
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.setAttribute("data-ready", ""), []);
  return (
    <div id="hooks" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <p id="path">
        {pathname} {search.get("q") ?? "none"} {params.slug ?? "no slug"}
      </p>
      <button id="push" onClick={() => router.push("/pricing")}>
        push
      </button>
      <button id="state" onClick={() => history.replaceState(null, "", "?q=new")}>
        state
      </button>
      <input id="text" ref={input} onChange={(event) => setText(event.currentTarget.value)} />
      <input
        id="check"
        type="checkbox"
        onChange={(event) => setText(String(event.currentTarget.checked))}
      />
      <p id="typed">{text}</p>
      <p id="focused">{String(focused)}</p>
      <button
        id="double"
        style={{ marginTop: -4, width: 100, opacity: 0.5 }}
        onDoubleClick={() => setDoubled(doubled + 1)}
      >
        double {doubled}
      </button>
      <svg id="svg" viewBox="0 0 10 10" strokeWidth={2} strokeLinecap="round" fillOpacity={0.5}>
        <path d={`M0 0 L${doubled + 5} 5`} strokeWidth={doubled + 1} />
      </svg>
      <button id="first" onClick={() => save("a", 300)}>
        first
      </button>
      <button id="second" onClick={() => save("b", 3000)}>
        second
      </button>
      <p id="items">
        {items.join(" ")}, {saved.length} saved
      </p>
      <Chart />
      <Browser />
      <Script
        id="lazy"
        src="/script.js"
        onReady={() => document.body.setAttribute("data-script", "ready")}
      />
    </div>
  );
}
