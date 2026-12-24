import localFont from "next/font/local";

const pacifico = localFont({ src: "../../components/pacifico.woff2", load: "idle" });
const unopened = localFont({ src: "../../components/pacifico.woff2", load: "idle" });

export default function Page() {
  return (
    <>
      <p id="shows" className={pacifico.className}>
        shows
      </p>
      <p hidden className={unopened.className}>
        hidden
      </p>
    </>
  );
}
