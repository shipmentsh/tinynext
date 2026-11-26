"use client";

import { useState } from "react";

import { add } from "../app/contact/actions";

export function Adder() {
  const [sum, setSum] = useState<number | null>(null);
  return (
    <button id="add" onClick={async () => setSum(await add(2, 3))}>
      sum {sum ?? "?"}
    </button>
  );
}
