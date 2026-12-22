import { useEffect, useState } from "react";

const DAWN = 6;
const DUSK = 18.5;

/** Where the sun (or, after dark, the moon) is along its arc right now. */
const readSky = (now = new Date()) => {
  const hour = now.getHours() + now.getMinutes() / 60;
  const night = hour < DAWN || hour >= DUSK;
  const along = night ? ((hour - DUSK + 24) % 24) / (24 - DUSK + DAWN) : (hour - DAWN) / (DUSK - DAWN);
  const phase = night ? "night" : hour < 8.5 ? "dawn" : hour >= 16.5 ? "dusk" : "day";
  return { phase, x: 8 + along * 84, y: 58 - Math.sin(along * Math.PI) * 44 };
};

/**
 * The view behind the app: three misty ridges and a sun that stands where the
 * real one does at this hour. Still, apart from fog drifting across it in CSS.
 */
export default function UdoBackground() {
  const [sky, setSky] = useState(readSky);

  useEffect(() => {
    const timer = setInterval(() => setSky(readSky()), 300_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.phase = sky.phase;
  }, [sky.phase]);

  return (
    <div className="view" aria-hidden="true">
      <span className="view-sun" style={{ left: `${sky.x}%`, top: `${sky.y}%` }} />
      <svg className="view-ridges" viewBox="0 0 1440 480" preserveAspectRatio="none">
        <path className="is-far" d="M0 210 C 90 170 150 120 240 128 C 330 136 380 196 470 190 C 570 183 620 84 730 78 C 840 72 890 168 990 176 C 1090 184 1150 122 1250 118 C 1330 115 1390 150 1440 172 V480 H0 Z" />
        <path className="is-mid" d="M0 300 C 110 268 190 214 300 226 C 420 239 480 306 600 298 C 720 290 790 206 910 206 C 1030 206 1100 286 1210 288 C 1310 290 1380 250 1440 232 V480 H0 Z" />
        <path className="is-near" d="M0 372 C 140 350 230 316 360 330 C 500 345 590 398 740 388 C 890 378 980 312 1120 316 C 1250 320 1350 372 1440 380 V480 H0 Z" />
      </svg>
      <span className="view-fog" />
      <span className="view-fog is-low" />
    </div>
  );
}
