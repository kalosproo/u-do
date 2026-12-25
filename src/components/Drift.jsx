import { useEffect, useRef } from "react";

const TICK = "M-5 0 L-1.5 3.6 L5.5 -4";
const range = (n) => Array.from({ length: n }, (_, i) => i);
/** A line that anime.js draws; it starts undrawn. */
const drawn = (d, more) => <path className="drift-draw" pathLength="1" d={d} {...more} />;

const ART = {
  list: [200, 176, <>
    <rect className="drift-sheet" x="1" y="1" width="198" height="174" rx="20" />
    <path d="M24 30h70" strokeWidth="4" />
    {[[64, 112], [100, 84], [136, 112]].map(([y, w]) => (
      <g key={y}>
        <circle cx="34" cy={y} r="10" />
        <path d={`M58 ${y}h${w}`} />
        {drawn(TICK, { transform: `translate(34 ${y})`, strokeWidth: 2.6 })}
      </g>
    ))}
  </>],
  calendar: [180, 180, <>
    <rect className="drift-sheet" x="1" y="1" width="178" height="178" rx="20" />
    <path d="M1 48h178M52 -8v20M128 -8v20" />
    {range(20).map((i) => <circle key={i} className="drift-day" cx={30 + (i % 5) * 30} cy={74 + Math.floor(i / 5) * 27} r="5" />)}
  </>],
  clock: [150, 150, <>
    <circle className="drift-sheet" cx="75" cy="75" r="73" />
    {range(12).map((i) => <path key={i} d={`M75 12v${i % 3 ? 6 : 12}`} transform={`rotate(${i * 30} 75 75)`} />)}
    <path className="drift-hour" d="M75 75V42" strokeWidth="4" />
    <path className="drift-minute" d="M75 75V26" strokeWidth="2.6" />
  </>],
  bars: [180, 140, <>
    <rect className="drift-sheet" x="1" y="1" width="178" height="138" rx="20" />
    {[34, 58, 46, 78, 92].map((h, i) => <g key={h}>{drawn(`M${34 + i * 27} 118v${-h}`, { strokeWidth: 16, strokeLinecap: "butt" })}</g>)}
  </>],
  ring: [130, 130, <>
    <circle className="drift-sheet" cx="65" cy="65" r="63" />
    <circle cx="65" cy="65" r="42" strokeWidth="9" opacity="0.25" />
    {drawn("M65 23a42 42 0 1 1 0 84a42 42 0 1 1 0 -84", { strokeWidth: 9 })}
    {drawn(TICK, { transform: "translate(65 65) scale(2.2)", strokeWidth: 2 })}
  </>],
};

/* What it is, how far across it rises (%), how near it is (1 far,
   3 close), how much of its climb is behind it when the page opens, its tilt.
   Phones show the first six. */
const TILES = [
  ["list", 70, 3, 0.18, 6],
  ["clock", 14, 2, 0.42, -5],
  ["bars", 82, 2, 0.5, -4],
  ["ring", 46, 1, 0.3, 5],
  ["calendar", 11, 3, 0.08, -7],
  ["list", 34, 1, 0.56, 4],
  ["calendar", 90, 1, 0.16, 6],
  ["ring", 58, 2, 0.04, -6],
  ["bars", 24, 1, 0.68, 3],
  ["clock", 40, 3, 0.62, 5],
];
const DEPTH = { 1: { size: 0.5, ink: 0.2, trip: 96 }, 2: { size: 0.8, ink: 0.3, trip: 76 }, 3: { size: 1.15, ink: 0.4, trip: 60 } };

/**
 * The things you plan with, floating up behind the app and finishing
 * themselves. The floating is CSS, so the graphics chip does it alone;
 * anime.js only draws the ticks and bars, for a few seconds per climb.
 */
export default function Drift() {
  const host = useRef(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    let stop = null;
    let gone = false;
    // After the page has settled: nothing here is worth a slower start.
    const timer = setTimeout(() => {
      import("../utils/driftFinish")
        .then(({ finishTiles }) => { if (!gone) stop = finishTiles([...host.current.children]); })
        .catch(() => {}); // Offline: the tiles still float, just unfinished.
    }, 2000);
    return () => { gone = true; clearTimeout(timer); stop?.(); };
  }, []);

  return (
    <div className="drift" ref={host}>
      {TILES.map(([kind, x, near, from, tilt], i) => {
        const [w, h, art] = ART[kind];
        const { size, ink, trip } = DEPTH[near];
        return (
          <svg
            key={i}
            className="drift-tile"
            data-kind={kind}
            viewBox={`-2 -10 ${w + 4} ${h + 14}`}
            style={{ "--w": `${w * size}px`, "--x": `${x}cqw`, "--tilt": `${tilt}deg`, "--ink": ink, "--trip": `${trip}s`, "--from": `${-from * trip}s` }}
          >
            {art}
          </svg>
        );
      })}
    </div>
  );
}
