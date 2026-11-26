import { h } from "preact";
import { useCallback, useLayoutEffect, useRef } from "preact/hooks";
import type { ReactElement, SyntheticEvent } from "react";

import { toImg } from "../../image.js";
import type { ImageProps } from "../../image.js";

export const getImageProps = (props: ImageProps) => ({ props: toImg(props).img });

export default function Image(props: ImageProps) {
  const { img, isBlurred } = toImg(props);
  const { ref, onLoad } = props;
  const own = useRef<HTMLImageElement | null>(null);
  const loaded = useRef("");
  const keep = useCallback(
    (element: HTMLImageElement | null) => {
      own.current = element;
      if (typeof ref === "function") return ref(element);
      if (ref) ref.current = element;
      return;
    },
    [ref],
  );
  // It may be there before this is.
  useLayoutEffect(() => {
    const { complete, naturalWidth } = own.current!;
    if (complete && naturalWidth) own.current!.dispatchEvent(new Event("load"));
  }, [img.src]);

  function load(event: SyntheticEvent<HTMLImageElement>) {
    if (loaded.current === img.src) return;
    loaded.current = img.src;
    if (isBlurred) event.currentTarget.style.backgroundImage = "";
    onLoad?.(event);
  }
  return h("img", { ...img, ref: keep, onLoad: load } as object) as ReactElement;
}
