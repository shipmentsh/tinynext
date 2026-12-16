import { Fragment, h } from "preact";

const STYLE =
  "body{color:#000;background:#fff;margin:0}" +
  '.next-error{font-family:system-ui,"Segoe UI",Roboto,Helvetica,Arial,sans-serif,"Apple Color Emoji","Segoe UI Emoji";height:100vh;text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:center}' +
  ".next-error-h1{display:inline-block;margin:0 20px 0 0;padding:0 23px 0 0;font-size:24px;font-weight:500;vertical-align:top;line-height:49px;border-right:1px solid rgba(0,0,0,.3)}" +
  ".next-error h2{display:inline-block;font-size:14px;font-weight:400;line-height:49px;margin:0}" +
  "@media (prefers-color-scheme:dark){body{color:#fff;background:#000}.next-error-h1{border-color:rgba(255,255,255,.3)}}";

/** Next.js's own 404 page, for a site without `app/not-found`. */
export default function NotFound() {
  return h(
    Fragment,
    null,
    h("title", null, "404: This page could not be found."),
    h("style", { dangerouslySetInnerHTML: { __html: STYLE } }),
    h(
      "div",
      { className: "next-error" },
      h(
        "div",
        null,
        h("h1", { className: "next-error-h1" }, "404"),
        h("h2", null, "This page could not be found."),
      ),
    ),
  );
}
