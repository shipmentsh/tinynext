import { useState } from "react";

import "./chart.css";

export default function Chart() {
  const [bars, setBars] = useState(1);
  return (
    <button id="chart" className="chart" onClick={() => setBars(bars + 1)}>
      bars {bars}
    </button>
  );
}

export function Width() {
  return <i id="width">{window.innerWidth}</i>;
}
