"use client";

import { catchError } from "next/error";
import Link from "next/link";
import { useRouter } from "next/navigation.js";
import { use, useContext, useState } from "react";

import { Open, Tabs } from "./tabs";

export function Tab({ name }: { name: string }) {
  const [, open] = useContext(Open);
  return (
    <button id={name} onClick={() => open(name)}>
      {name}
    </button>
  );
}

export function Values(props: {
  day: Date;
  map: Map<string, number>;
  set: Set<string>;
  later: Promise<string>;
}) {
  const [on, setOn] = useState(false);
  return (
    <button id="values" data-on={on} onClick={() => setOn(true)}>
      {props.day.getUTCFullYear()} {props.map.get("a")} {String(props.set.has("b"))}{" "}
      {use(props.later)}
    </button>
  );
}

export function Stays() {
  const [stopped, setStopped] = useState(0);
  const router = useRouter();
  return (
    <>
      <Link
        id="stays"
        href="/about"
        onNavigate={(event) => {
          event.preventDefault();
          setStopped(stopped + 1);
        }}
      >
        stopped {stopped}
      </Link>
      <button id="go" onClick={() => router.push("/about", { scroll: false })}>
        go
      </button>
      <Tabs>
        <Tabs.Panel />
      </Tabs>
    </>
  );
}

const Boundary = catchError<{ title: string }>(({ title }, { error, reset }) => {
  const [tries, setTries] = useState(0);
  return (
    <>
      <p id="caught">
        {title}: {(error as Error).message} {tries}
      </p>
      <button id="count" onClick={() => setTries(tries + 1)}>
        count
      </button>
      <button id="reset" onClick={reset}>
        reset
      </button>
    </>
  );
});

function Breaks() {
  const [broken, setBroken] = useState(false);
  if (broken) throw new Error("broke");
  return (
    <button id="break" onClick={() => setBroken(true)}>
      break
    </button>
  );
}

export const Caught = () => (
  <Boundary title="Oh no">
    <Breaks />
  </Boundary>
);
