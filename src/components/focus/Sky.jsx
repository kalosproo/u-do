import { ARC, sunAt } from "./sunPath";

/**
 * A session drawn as a sky. The sun crosses from one ridge to the other while
 * focus runs; on a break dusk falls and it goes down behind the hill. `lap`
 * changes when a new focus begins, so the sun rises again on the left instead
 * of sliding back across.
 */
function Sky({ progress, isBreak = false, lap = 0 }) {
  const sun = sunAt(progress, isBreak);
  const warmth = isBreak ? 1 : Math.round((1 - Math.sin(Math.PI * progress)) * 8) / 20;

  return (
    <div className={`sky ${isBreak ? "is-dusk" : ""}`} aria-hidden="true" style={{ "--sun-x": sun.x.toFixed(3), "--sun-y": sun.y.toFixed(3) }}>
      <svg className="sky-arc" viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d={ARC} />
      </svg>
      <svg className="sky-arc is-passed" viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d={ARC} />
      </svg>
      <span key={lap} className="sky-sun">
        <i />
      </span>
      <svg className="sky-ridges" viewBox="0 0 1000 300" preserveAspectRatio="none">
        <path className="is-far" d="M0 104 C 34 78 66 60 104 68 C 170 82 214 142 318 156 C 420 170 470 138 566 150 C 664 162 716 150 780 112 C 834 80 868 58 912 66 C 954 74 980 92 1000 98 V300 H0 Z" />
        <path className="is-mid" d="M0 172 C 70 146 132 138 208 164 C 300 196 384 218 484 206 C 604 192 664 218 762 192 C 852 168 922 136 1000 152 V300 H0 Z" />
        <path className="is-near" d="M0 238 C 118 208 238 222 358 246 C 498 272 622 252 760 234 C 860 222 938 222 1000 232 V301 H0 Z" />
      </svg>
      <span className="sky-dusk" style={{ opacity: warmth }} />
    </div>
  );
}

export default Sky;
