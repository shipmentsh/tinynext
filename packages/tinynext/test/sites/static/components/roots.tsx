"use client";

import { useEffect, useState } from "react";

/** Renders nothing on the server, as a cookie banner does. */
export function Later() {
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(true), []);
  return shown ? <p id="later">Later</p> : null;
}

/** Nothing at first, opened by a button, next to another that's the same. */
export function Pair({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    addEventListener(`open-${name}`, show);
    return () => removeEventListener(`open-${name}`, show);
  }, []);
  return open ? (
    <>
      <i>{name}1</i>
      <i>{name}2</i>
    </>
  ) : null;
}

/** No box at first, as a closed dialog or a hidden banner. */
export function Hidden() {
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(true), []);
  return (
    <p id="hidden" hidden={!shown}>
      Shown
    </p>
  );
}

/** Its own first node changes to another element. */
export function Switch() {
  const [open, setOpen] = useState(false);
  if (open) return <section id="switched">Open</section>;
  return (
    <button id="switch" onClick={() => setOpen(true)}>
      Open
    </button>
  );
}

/** Lives in the page's own <svg>. */
export function Dot() {
  const [big, setBig] = useState(false);
  useEffect(() => setBig(true), []);
  return big ? <rect id="big" width="4" height="4" /> : <circle id="small" r="2" />;
}

/** Reorders its own top nodes, and keeps what they hold. */
export function Order() {
  const [names, setNames] = useState(["a", "b", "c"]);
  return (
    <>
      {names.map((name) => (
        <input key={name} id={`order-${name}`} aria-label={name} />
      ))}
      <button
        id="reverse"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setNames(names.toReversed())}
      >
        Reverse
      </button>
    </>
  );
}
