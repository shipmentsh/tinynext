"use client";

import { use, useState } from "react";

export default function Page({ searchParams }: PageProps<"/waits">) {
  const { q = "nothing" } = use(searchParams);
  const [count, setCount] = useState(0);
  return (
    <button id="count" onClick={() => setCount(count + 1)}>
      {q} {count}
    </button>
  );
}
