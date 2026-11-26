import { ImageResponse } from "next/og";

export const size = { width: 600, height: 315 };

const load = async () => {
  const font = await fetch(new URL("../../../components/pacifico.ttf", import.meta.url));
  return font.arrayBuffer();
};

async function Name({ of }: { of: Promise<{ name: string }> }) {
  return <div>{(await of).name}</div>;
}

export default async function Card({ params }: { params: Promise<{ name: string }> }) {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", background: "white", fontFamily: "Pacifico" }}>
      <Name of={params} />
    </div>,
    { ...size, fonts: [{ name: "Pacifico", data: await load() }] },
  );
}
