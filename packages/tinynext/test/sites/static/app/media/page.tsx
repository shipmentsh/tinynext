import type { Metadata } from "next";
import { Inter, Source_Serif_4 } from "next/font/google";
import localFont from "next/font/local";
import Image from "next/image";

import { Dialog } from "../../components/dialog";
import { Gallery } from "../../components/gallery";
import photo from "../../components/photo.jpg";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const serif = Source_Serif_4({ subsets: ["latin"], weight: "600", style: "italic" });
const script = localFont({ src: "../../components/pacifico.woff2", fallback: ["cursive"] });

export const metadata: Metadata = { title: "Media", openGraph: { title: "Media" } };

export default function Page() {
  return (
    <main className={inter.variable}>
      <h1 className={serif.className}>Media</h1>
      <p id="inter" style={{ fontFamily: "var(--font-inter)" }}>
        Inter
      </p>
      <p id="script" className={script.className}>
        Script
      </p>
      <Image id="first" src={photo} alt="" width={400} priority placeholder="blur" />
      <Image id="public" src="/photo.jpg" alt="" width={300} height={225} />
      <div style={{ position: "relative", width: 200, height: 100 }}>
        <Image id="fill" src={photo} alt="" fill sizes="200px" style={{ objectFit: "cover" }} />
      </div>
      <Gallery />
      <Dialog title="Open">
        <Image id="unseen" src={photo} alt="" width={40} placeholder="blur" />
      </Dialog>
    </main>
  );
}
