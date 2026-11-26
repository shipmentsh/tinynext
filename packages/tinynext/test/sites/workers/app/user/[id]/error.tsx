"use client";

import { useState } from "react";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  const [count, setCount] = useState(0);
  return (
    <main>
      <p id="error" onClick={() => setCount(count + 1)}>
        {error.message || "failed"} {count}
      </p>
      <button id="reset" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
