import type { ReactNode } from "react";

export const generateStaticParams = () => [{ lang: "en" }, { lang: "fr" }];

export default function Layout({ children }: { children: ReactNode }) {
  return <section>{children}</section>;
}
