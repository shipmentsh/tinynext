"use client";

import { useState } from "react";
import type { ReactNode } from "react";

interface Props {
  items: { name: string; tag: ReactNode }[];
  row?: boolean;
}

export function Features({ items, row }: Props) {
  const [shown, setShown] = useState(false);
  if (row)
    return (
      <tr>
        <td>
          <button id="row" onClick={() => setShown(!shown)}>
            {shown ? "on" : "off"}
          </button>
        </td>
      </tr>
    );
  return (
    <ul id="features" onClick={() => setShown(true)}>
      {items.map(({ name, tag }) => (
        <li key={name}>
          {name} {shown && tag}
        </li>
      ))}
    </ul>
  );
}
