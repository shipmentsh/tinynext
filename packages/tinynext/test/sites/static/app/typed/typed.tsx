"use client";

import { useState } from "react";

export function Typed() {
  const [name, setName] = useState("you");
  const [agree, setAgree] = useState(false);
  const [size, setSize] = useState("small");
  const [other, setOther] = useState("same");
  return (
    <div>
      <input id="name" value={name} onChange={(event) => setName(event.target.value)} />
      <input
        id="agree"
        type="checkbox"
        checked={agree}
        onChange={(event) => setAgree(event.target.checked)}
      />
      <select id="size" value={size} onChange={(event) => setSize(event.target.value)}>
        <option>small</option>
        <option>large</option>
      </select>
      <select id="other" onChange={() => setOther("changed")}>
        <option>one</option>
        <option>two</option>
      </select>
      <input id="free" />
      <output>
        {name}, {String(agree)}, {size}, {other}
      </output>
    </div>
  );
}
