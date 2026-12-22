import { useId } from "react";

const RIDGE = "C 18 50 30 32 50 35 C 66 38 74 52 92 47 C 108 42 118 25 134 29 C 146 32 153 44 160 48";

/** The app's view as a small mark. `rise` is how far up the sun is, 0 to 1; without it, it keeps rising. */
export default function SunRidge({ rise }) {
  const id = useId();
  return (
    <svg className={`sun-ridge ${rise === undefined ? "is-rising" : ""}`} viewBox="0 0 160 64" aria-hidden="true">
      <clipPath id={id}>
        <path d={`M0 0 V58 ${RIDGE} V0 Z`} />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <circle cx="86" cy="17" r="13" style={{ "--rise": rise }} />
      </g>
      <path d={`M0 58 ${RIDGE}`} />
    </svg>
  );
}
