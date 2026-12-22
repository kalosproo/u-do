import { useMemo } from "react";

import FocusCard from "../components/focus/FocusCard";
import FriendsFocusing from "../components/focus/FriendsFocusing";
import FocusLeaderboard from "../components/focus/FocusLeaderboard";
import ExamCountdowns from "../components/ExamCountdowns";
import GradesCard from "../components/GradesCard";
import { useAuth } from "../hooks/useAuth";
import { useFocus } from "../hooks/useFocus";
import { formatMinutes } from "../utils/focusTimer";
import { focusStats } from "../utils/focusStats";
import { GOAL_OPTIONS, goalLabel } from "../utils/focusGoal";

const shortDay = (key) =>
  new Date(`${key}T00:00:00`).toLocaleDateString(undefined, { weekday: "narrow" });

const longDay = (key) =>
  new Date(`${key}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

/**
 * Focus: the timer first, then what it has counted. Signed in, that is the
 * account's history across devices; signed out, this device's. Exams, grades
 * and friends follow for anyone with an account.
 */
function Focus() {
  const { user } = useAuth();
  const focus = useFocus();
  const stats = useMemo(() => focusStats(focus.log), [focus.log]);
  const { goal } = focus;
  const top = Math.max(25, goal, ...stats.last14.map((d) => d.minutes));
  const subjectTop = stats.subjects[0]?.minutes || 1;

  return (
    <section className="page settle focus-page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Focus</h1>
          <p className="page-sub">Set a length, say what it&apos;s for, and start.</p>
        </div>
      </header>

      <FocusCard />

      <section className="panel study" aria-label="Your study time">
        <div className="study-days">
          <div className="panel-head">
            <h2>Your study time</h2>
            <div className="study-goal" role="group" aria-label="Daily focus goal">
              <span>Daily goal</span>
              {GOAL_OPTIONS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`chip ${goal === value ? "active" : ""}`}
                  aria-pressed={goal === value}
                  onClick={() => focus.setGoal(value)}
                >
                  {goalLabel(value)}
                </button>
              ))}
            </div>
          </div>

          <div className="study-chart" role="img" aria-label={`Focus minutes over the last 14 days, ${formatMinutes(stats.last14.reduce((sum, d) => sum + d.minutes, 0))} in total`}>
            <div className={`study-plot ${stats.best ? "" : "is-empty"}`}>
              {goal ? (
                <span className="study-goal-line" style={{ bottom: `${(goal / top) * 100}%` }}>
                  <span>{goalLabel(goal)} goal</span>
                </span>
              ) : null}
              {stats.last14.map((day) => (
                <i
                  key={day.key}
                  className={goal && day.minutes >= goal ? "is-met" : ""}
                  style={{ height: `${(day.minutes / top) * 100}%` }}
                  title={`${longDay(day.key)}: ${formatMinutes(day.minutes)}`}
                >
                  {day.minutes ? <em>{Math.round(day.minutes)}</em> : null}
                </i>
              ))}
            </div>
            <div className="study-axis">
              {stats.last14.map((day) => (
                <span key={day.key}>{shortDay(day.key)}</span>
              ))}
            </div>
          </div>
          <p className="panel-note">
            {stats.best
              ? `Minutes a day, last 14 days. Your best was ${formatMinutes(stats.best.minutes)} on ${longDay(stats.best.key)}.`
              : "No sessions yet. Your first one shows up here."}{" "}
            {user ? "Counted on every device you use." : "Counted on this device. Sign in to keep it across devices."}
          </p>
        </div>

        <div className="study-side">
          <dl className="study-figures">
            {[
              ["This week", formatMinutes(stats.week)],
              ["Today", formatMinutes(stats.today)],
              ["This month", formatMinutes(stats.month)],
              ["Streak", `${stats.streak} ${stats.streak === 1 ? "day" : "days"}`],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>

          <h3 className="panel-title">By subject, last 30 days</h3>
          {stats.subjects.length ? (
            <ul className="study-subjects">
              {stats.subjects.slice(0, 8).map((subject) => (
                <li key={subject.name}>
                  <span>{subject.name}</span>
                  <span>{formatMinutes(subject.minutes)}</span>
                  <div className="bar" aria-hidden="true">
                    <span style={{ width: `${(subject.minutes / subjectTop) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="panel-note">Say what you&apos;re studying when you start and it adds up here.</p>
          )}
        </div>
      </section>

      {user ? (
        <div className="focus-cols">
          <div>
            <ExamCountdowns />
            <GradesCard />
          </div>
          <div>
            <FriendsFocusing />
            <FocusLeaderboard>
              <label className="focus-share">
                <input type="checkbox" checked={focus.shareFocus} onChange={(event) => focus.setShareFocus(event.target.checked)} />
                <span>
                  <strong>Share my focus with friends</strong>
                  <span className="panel-note">They see when you&apos;re focusing, how long is left, and your total this week. Never what you&apos;re studying.</span>
                </span>
              </label>
            </FocusLeaderboard>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default Focus;
