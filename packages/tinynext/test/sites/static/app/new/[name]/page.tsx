"use client";

import { ViewTransition, use, useState } from "react";

export default function Page({ params }: PageProps<"/new/[name]">) {
  const { name } = use(params);
  const [count, setCount] = useState(0);
  return (
    <>
      <ViewTransition name="title">
        <h1>{name}</h1>
      </ViewTransition>
      <button id="count" onClick={() => setCount(count + 1)}>
        {name} {count}
      </button>
    </>
  );
}
