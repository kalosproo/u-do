import { useEffect, useId, useMemo, useState } from "react";

import { useAuth } from "../hooks/useAuth";
import { useFocus } from "../hooks/useFocus";
import { loadEarned } from "../services/achievements";
import { BADGES, progressToward } from "../utils/achievements";
import { focusStats } from "../utils/focusStats";
import BadgeIcon from "./BadgeIcon";

const when = (key) =>
  new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

const UNIT = {
  focusSessions: "session",
  focusHours: "hours",
  focusStreak: "days in a row",
  habitStreak: "days in a row",
  tasksDone: "tasks",
};

/** A smooth line through the points, each bend following its neighbours. */
const smooth = (points) =>
  points.slice(1).reduce((d, [x, y], i) => {
    const [x0, y0] = points[i];
    const [px, py] = points[i - 1] || points[i];
    const [nx, ny] = points[i + 2] || [x, y];
    return `${d} C ${x0 + (x - px) / 6} ${y0 + (y - py) / 6} ${x - (nx - x0) / 6} ${y - (ny - y0) / 6} ${x} ${y}`;
  }, `M ${points[0].join(" ")}`);

// Three climbs, easiest badge first and the hardest on the summit. Every climb
// starts and ends at the same pass, so side by side they make one ridge.
const PASS = 60;
const CLIMBS = [["focus", "Focus"], ["habit", "Habits"], ["tasks", "Tasks"]].map(([stat, name]) => {
  const badges = BADGES.filter((badge) => badge.stat.startsWith(stat)).sort((a, b) => a.goal - b.goal);
  const points = badges.map((_, i) => [((i + 0.5) / badges.length) * 100, 82 - 68 * (i / (badges.length - 1)) ** 1.25]);
  return { name, badges, points, line: smooth([[0, PASS], ...points, [100, PASS]]) };
});

function Climb({ name, badges, points, line, earned, stats }) {
  const clip = useId();
  const next = badges.findIndex((badge) => !earned[badge.id]);

  return (
    <section className="climb" style={{ "--n": badges.length }}>
      <h3>{name}</h3>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <clipPath id={clip}>
          {badges.map((badge, i) => {
            const from = i ? points[i - 1][0] : 0;
            const walked = earned[badge.id] ? 1 : i === next ? progressToward(badge, stats) : 0;
            return (
              <rect
                key={badge.id}
                x={from}
                width={points[i][0] - from}
                height="100"
                style={{ "--i": i, transformOrigin: `${from}px 0`, transform: `scaleX(${walked})` }}
              />
            );
          })}
        </clipPath>
        <path className="climb-far" d="M 0 48 C 12 34 24 14 40 26 S 78 74 100 48 V 101 H 0 Z" />
        <path className="climb-land" d={`${line} V 101 H 0 Z`} />
        <path className="climb-ahead" d={line} />
        <path className="climb-walked" d={line} clipPath={`url(#${clip})`} />
      </svg>
      <ol>
        {badges.map((badge, i) => {
          const at = earned[badge.id];
          const have = Math.min(stats[badge.stat] || 0, badge.goal);
          return (
            <li key={badge.id} className={at ? "is-earned" : ""} style={{ "--i": i, "--y": points[i][1] / 100 }} title={badge.detail}>
              <span className="waypoint">
                <BadgeIcon name={badge.icon} />
              </span>
              <strong>{badge.title}</strong>
              <small>{at ? when(at) : `${have && badge.goal > 1 ? `${have} of ` : ""}${badge.goal} ${UNIT[badge.stat]}`}</small>
              <span className="sr-only">{badge.detail}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * Every badge as a waypoint on a ridge: the trail is lit as far as you've
 * walked, earned ones carry their date, the rest what they take. Only focus
 * time is known on this page, so only its waypoints can count up.
 */
function AchievementsPanel() {
  const { user } = useAuth();
  const focusLog = useFocus()?.log;
  const [state, setState] = useState({ uid: null, earned: {} });

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    loadEarned(user.uid).then((earned) => !cancelled && setState({ uid: user.uid, earned }));
    return () => {
      cancelled = true;
    };
  }, [user]);

  const stats = useMemo(() => {
    const { sessions, streak } = focusStats(focusLog || {});
    const minutes = Object.values(focusLog || {}).reduce((sum, day) => sum + (day.minutes || 0), 0);
    return { focusSessions: sessions, focusStreak: streak, focusHours: Math.floor(minutes / 60) };
  }, [focusLog]);

  if (!user) return null;

  // The ridge is drawn unlit until the badges arrive, so nothing jumps.
  const loading = state.uid !== user.uid;
  const earned = loading ? {} : state.earned;
  const count = BADGES.filter((badge) => earned[badge.id]).length;

  return (
    <article className="panel trail" aria-labelledby="trail-title" aria-busy={loading}>
      <header className="panel-head">
        <div>
          <h2 id="trail-title">Achievements</h2>
          <p className="panel-note">Friends see how many you&apos;ve earned. Once earned, a badge stays.</p>
        </div>
        {loading ? null : <p className="trail-count"><strong>{count}</strong> of {BADGES.length}</p>}
      </header>
      <div className="climbs">
        {CLIMBS.map((climb) => (
          <Climb key={climb.name} {...climb} earned={earned} stats={stats} />
        ))}
      </div>
    </article>
  );
}

export default AchievementsPanel;
