"use client";

import { useState } from "react";

export function Greeting() {
  const [name, setName] = useState("you");
  return (
    <>
      <input value={name} onChange={(event) => setName(event.target.value)} />
      <output>Hello {name}</output>
    </>
  );
}
