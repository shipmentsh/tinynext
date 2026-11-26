import type { ReactNode } from "react";

export const generateStaticParams = () => [{ name: "ada" }];

export default async function Layout({ params, children }: LayoutProps<"/new/[name]">) {
  const { name }: { name: string } = await params;
  const shown: ReactNode = children;
  return <section data-name={name}>{shown}</section>;
}
