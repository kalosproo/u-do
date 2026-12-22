import { useEffect, useState } from "react";

import { sunHeight } from "../utils/homeDay";

const END = 24 * 60;
const HOURS = [[6, "6 am"], [12, "Noon"], [18, "6 pm"]];

const clock = (minute) =>
  new Date(2000, 0, 1, 0, minute).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/**
 * The day drawn as the sun's path over a horizon: the sun stands at now, and
 * anything with a time sits where it falls. Classes are lengths, the rest dots.
 */
function DayArc({ items }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const minute = now.getHours() * 60 + now.getMinutes();
  const start = Math.min(5 * 60, minute, ...items.map((item) => item.start));
  const x = (m) => ((m - start) / (END - start)) * 100;
  const y = (m) => 50 - sunHeight(m) * 50;
  const path = (from, to) => {
    const steps = Math.max(1, Math.ceil((to - from) / 20));
    return Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps)
      .map((m) => `${x(m).toFixed(2)},${y(m).toFixed(2)}`)
      .join(" ");
  };

  const next = items.find((item) => !item.done && item.start > minute);
  const label = [
    `Your day at ${clock(minute)}.`,
    ...items.map((item) => `${clock(item.start)} ${item.title}${item.done ? ", done" : ""}.`),
  ].join(" ");

  return (
    <div className="day-arc" role="img" aria-label={label}>
      {next ? (
        <span className={`day-arc-next ${x(next.start) > 55 ? "is-left" : ""}`} style={{ "--x": `${x(next.start)}%` }}>
          <strong>{next.title}</strong> {clock(next.start)}
        </span>
      ) : null}
      <div className="day-arc-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <line className="day-arc-horizon" x1="0" x2="100" y1="50" y2="50" />
          <polyline className="day-arc-ahead" points={path(minute, END)} />
          <polyline className="day-arc-gone" points={path(start, minute)} />
          {items.map((item) => (item.end ? <polyline key={item.id} className="day-arc-class" points={path(item.start, item.end)} /> : null))}
        </svg>
        {HOURS.map(([hour, name]) => (
          <small key={hour} style={{ left: `${x(hour * 60)}%` }}>{name}</small>
        ))}
        {items.map((item) => (
          <i
            key={item.id}
            className={`day-arc-dot ${item.done || item.start <= minute ? "is-past" : ""}`}
            style={{ left: `${x(item.start)}%`, top: `${y(item.start)}%` }}
            title={`${clock(item.start)} ${item.title}`}
          />
        ))}
        {next ? <u style={{ left: `${x(next.start)}%`, height: `calc(${y(next.start)}% + 6px)` }} /> : null}
        <b className={`day-arc-sun ${sunHeight(minute) < 0 ? "is-down" : ""}`} style={{ left: `${x(minute)}%`, top: `${y(minute)}%` }} />
      </div>
    </div>
  );
}

export default DayArc;
