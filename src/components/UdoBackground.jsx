import { useEffect, useState } from "react";

import { readSky } from "../utils/sky";

// Far, middle, near.
const RIDGES = [
  "M0 210 C 90 170 150 120 240 128 C 330 136 380 196 470 190 C 570 183 620 84 730 78 C 840 72 890 168 990 176 C 1090 184 1150 122 1250 118 C 1330 115 1390 150 1440 172 V480 H0 Z",
  "M0 300 C 110 268 190 214 300 226 C 420 239 480 306 600 298 C 720 290 790 206 910 206 C 1030 206 1100 286 1210 288 C 1310 290 1380 250 1440 232 V480 H0 Z",
  "M0 372 C 140 350 230 316 360 330 C 500 345 590 398 740 388 C 890 378 980 312 1120 316 C 1250 320 1350 372 1440 380 V480 H0 Z",
];

/**
 * The view behind the app: three ridges in ink wash, and a sun that stands where
 * the real one does at this hour. Still, apart from fog drifting in CSS and
 * whatever the site puts in front of the hills.
 */
export default function UdoBackground({ children }) {
  const [sky, setSky] = useState(() => readSky());

  useEffect(() => {
    const timer = setInterval(() => setSky(readSky()), 300_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.phase = sky.phase;
  }, [sky.phase]);

  return (
    <div className="view" aria-hidden="true">
      <span className="view-sun" style={{ "--x": `${sky.x}%`, "--y": `${sky.y}%` }} />
      <svg className="view-ridges" viewBox="0 0 1440 480" preserveAspectRatio="none">
        {RIDGES.map((d, i) => (
          <g key={d} style={{ "--ridge": `var(--ridge-${i + 1})` }}>
            <linearGradient id={`view-wash-${i}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" />
              <stop offset="1" />
            </linearGradient>
            <path d={d} fill={`url(#view-wash-${i})`} />
          </g>
        ))}
      </svg>
      {children}
      <span className="view-fog" />
      <span className="view-fog is-low" />
    </div>
  );
}
