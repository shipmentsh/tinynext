import { ImageResponse } from "next/og";

export const size = { width: 300, height: 100 };

export default function Card() {
  return new ImageResponse(<div style={{ background: "red", width: "100%" }} />, size);
}
