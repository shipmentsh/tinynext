import type { ReactElement } from "react";

export interface ImageResponseOptions extends ResponseInit {
  width?: number;
  height?: number;
  emoji?: "twemoji" | "blobmoji" | "noto" | "openmoji" | "fluent" | "fluentFlat";
  fonts?: {
    name: string;
    data: ArrayBuffer;
    weight?: 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
    style?: "normal" | "italic";
  }[];
}

// As in Next.js. A layer gives way to the classes of `tw`.
const CSS = "@layer base{div{display:flex}}";

/** A PNG of some JSX. */
export class ImageResponse extends Response {
  constructor(element: ReactElement, options: ImageResponseOptions = {}) {
    const { width = 1200, height = 630, emoji, fonts, ...init } = options;
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const { render } = await import("takumi-js");
        controller.enqueue(await render(element, { width, height, emoji, fonts, css: CSS }));
        controller.close();
      },
    });
    const headers = new Headers(init.headers);
    if (!headers.has("content-type")) headers.set("content-type", "image/png");
    super(body, { ...init, headers });
  }
}
