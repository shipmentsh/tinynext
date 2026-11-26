import { useState } from "react";

export default function Lazy() {
  const [on, setOn] = useState(false);
  return (
    <button id="lazy" onClick={() => setOn(!on)}>
      lazy {String(on)}
    </button>
  );
}
