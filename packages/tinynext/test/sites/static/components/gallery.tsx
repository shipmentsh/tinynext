"use client";

import Image from "next/image";
import { useState } from "react";

import photo from "./photo.jpg";

/** What's there before the script is still reported. */
export function Gallery() {
  const [width, setWidth] = useState(0);
  const [loads, setLoads] = useState(0);
  const [shown, setShown] = useState(false);
  return (
    <div>
      <Image
        id="island"
        src={photo}
        alt=""
        width={100}
        placeholder="blur"
        loading="eager"
        onLoad={(event) => {
          setWidth(event.currentTarget.naturalWidth);
          setLoads((count) => count + 1);
        }}
      />
      <p id="loaded">
        {width > 0 ? "loaded" : "loading"} {loads}
      </p>
      <button id="more" onClick={() => setShown(true)}>
        more
      </button>
      {shown && (
        <>
          <Image id="later" src={photo} alt="" width={40} loading="eager" />
          <Image id="later-public" src="/photo.jpg" alt="" width={40} height={30} />
        </>
      )}
    </div>
  );
}
