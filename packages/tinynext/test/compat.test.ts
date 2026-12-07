import { expect, test } from "vite-plus/test";

import { analyze } from "../src/plugin/compat.ts";

const needs = (code: string) => analyze("/a.tsx", code).compat;

test.each([
  [
    "hooks",
    `import { useState } from "react"; export const A = () => { const [a] = useState(0); return <p>{a}</p>; };`,
  ],
  [
    "createPortal",
    `import { createPortal } from "react-dom"; export const A = () => createPortal(<p />, document.body);`,
  ],
  ["handlers", `export const A = () => <input onChange={() => {}} />;`],
  ["props before a radio's type", `export const A = (p) => <input {...p} type="radio" />;`],
  ["a style object of strings", `export const A = () => <p style={{ color: "red" }} />;`],
  [
    "types",
    `import type { ReactNode } from "react"; export const A = (p: { c: ReactNode }) => <p>{p.c}</p>;`,
  ],
  [
    "form state",
    `import { useFormStatus } from "react-dom"; export const A = () => <p>{String(useFormStatus().pending)}</p>;`,
  ],
  ["custom component defaultValue", `export const A = () => <Tabs defaultValue="a" />;`],
  [
    "local variable named persist",
    `export const A = () => { const persist = true; return <p>{String(persist)}</p>; };`,
  ],
])("%s: Preact core is enough", (_, code) => {
  expect(needs(code)).toBe(false);
});

test.each([
  ["a style object that's computed", `export const A = ({ s }) => <p style={s} />;`],
  ["a style for a component", `export const A = () => <B style={{ width: 1 }} />;`],
  ["props after a radio's type", `export const A = (p) => <input type="radio" {...p} />;`],
  ["props on a text input", `export const A = (p) => <input {...p} type="text" />;`],
  [
    "nativeEvent member access",
    `export const A = () => <button onClick={(e) => console.log(e.nativeEvent)} />;`,
  ],
])("%s: needs preact/compat", (_, code) => {
  expect(needs(code)).toBe(true);
});

test.each([
  [`export const A = () => <form action="/search" />;`, false],
  [`export const A = ({ save }) => <form action={save} />;`, true],
  [`export const A = (props) => <form {...props} />;`, true],
  [`import Form from "next/form"; export const A = () => <Form action="/search" />;`, false],
  [`import Form from "next/form"; export const A = ({ save }) => <Form action={save} />;`, true],
])("%s: posts with JavaScript is %s", (code, forms) => {
  expect(analyze("/a.tsx", code).forms).toBe(forms);
});
