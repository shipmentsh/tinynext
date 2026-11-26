import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Hooks } from "../../../components/hooks";

import "./blog.css";

const posts: Record<string, string> = { one: "One", "café au lait": "Café" };

interface Props {
  params: Promise<{ slug: string }>;
}

export const generateStaticParams = () => [...Object.keys(posts), "gone"].map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: posts[(await params).slug], alternates: { canonical: "/blog" } };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  if (!posts[slug]) notFound();
  return (
    <article>
      <h1>{posts[slug]}</h1>
      <Hooks />
    </article>
  );
}
