"use client";

import { useEffect, useId, useState } from "react";

import styles from "./counter.module.css";

export function Counter({ start = 0, label }: { start?: number; label: string }) {
  const [count, setCount] = useState(start);
  const [on, setOn] = useState(false);
  const id = useId();
  useEffect(() => setOn(true), []);
  return (
    <button
      id={id}
      className={styles.button}
      data-on={on}
      style={{ padding: 10 }}
      onClick={() => setCount(count + 1)}
    >
      {label} {count}
    </button>
  );
}
