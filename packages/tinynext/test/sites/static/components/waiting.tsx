"use client";

import { useEffect, useState } from "react";

export const hydrate = "use";

function useStarted() {
  const [started, setStarted] = useState(false);
  useEffect(() => setStarted(true), []);
  return started || undefined;
}

export function Later({ id }: { id: string }) {
  const [count, setCount] = useState(0);
  return (
    <button type="button" id={id} data-started={useStarted()} onClick={() => setCount(count + 1)}>
      {id} {count}
    </button>
  );
}

export function Opener() {
  return (
    <>
      <button
        type="button"
        id="opener"
        data-started={useStarted()}
        commandfor="note"
        command="show-modal"
      >
        open
      </button>
      <dialog id="note">note</dialog>
    </>
  );
}
