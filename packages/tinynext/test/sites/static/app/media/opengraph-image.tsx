import { ImageResponse } from "next/og";

export const alt = "A card";
export const size = { width: 600, height: 315 };

export default function Card() {
  return new ImageResponse(
    <div tw="flex w-full h-full bg-black text-white">
      <div>Media</div>
    </div>,
    size,
  );
}
