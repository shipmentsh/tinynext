import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://example.com"),
  title: { default: "Site", template: "%s | Site" },
  description: 'A "test" site',
};

export const viewport: Viewport = { themeColor: "#fff" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header>
          <nav className="space-y">
            <Link href="/">Home</Link> <Link href="/pricing">Pricing</Link>{" "}
            <Link href="/blog/one" prefetch={false}>
              Blog
            </Link>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
