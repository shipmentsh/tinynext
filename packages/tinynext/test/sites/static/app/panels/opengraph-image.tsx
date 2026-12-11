import { ImageResponse } from "next/og";

export const generateImageMetadata = () => [
  { id: "wide", size: { width: 120, height: 60 }, alt: "Wide" },
  { id: "tall", size: { width: 60, height: 120 }, alt: "Tall" },
];

export default async function Image({ id }: { id: Promise<string> }) {
  const shape = await id;
  const size = shape === "wide" ? { width: 120, height: 60 } : { width: 60, height: 120 };
  return new ImageResponse(<div style={{ display: "flex" }}>{shape}</div>, size);
}
