import { useState } from "react";
import { FiMaximize2, FiPause, FiPlay, FiSquare } from "react-icons/fi";
import { Link, useLocation } from "react-router-dom";

import { useFocus } from "../../hooks/useFocus";
import { MAX_MINUTES, PRESETS, cleanMinutes, formatClock, formatMinutes, lastDays } from "../../utils/focusTimer";
import { toDateKey } from "../../utils/dateKeys";
import { goalLabel, goalProgress } from "../../utils/focusGoal";
import Sky from "./Sky";
import { DIAL, dialProgress, secondsProgress, sunAt } from "./sunPath";

/** Today against the daily goal and, away from the Focus page, the week behind it. */
function Today({ focus, onFocusPage }) {
  const { minutes } = focus.log[toDateKey(new Date())] || { minutes: 0 };
  const days = lastDays(focus.log, 7);
  const top = Math.max(25, ...days.map((day) => day.minutes));

  return (
    <div className="focus-today">
      <div className="focus-today-main">
        <p>
          <strong>{formatMinutes(minutes)}</strong> {focus.goal ? `of ${goalLabel(focus.goal)} today` : "today"}
        </p>
        {focus.goal ? (
          <div className="bar" aria-hidden="true">
            <span className={minutes >= focus.goal ? "is-done" : ""} style={{ width: `${goalProgress(minutes, focus.goal) * 100}%` }} />
          </div>
        ) : null}
        {onFocusPage ? null : <Link to="/focus">See your study time</Link>}
      </div>
      {onFocusPage ? null : (
        <div className="focus-today-week" aria-hidden="true">
          <div>
            {days.map((day, i) => (
              <i key={day.key} className={i === 6 ? "is-today" : ""} style={{ height: `${Math.max(6, (day.minutes / top) * 100)}%` }} />
            ))}
          </div>
          <small>Last 7 days</small>
        </div>
      )}
    </div>
  );
}

/**
 * Focus: a window onto the sky. Drag the sun along its arc to set a length,
 * say what it's for if you like, start. While a session runs the same sun
 * crosses the same arc, and the full screen opens onto it.
 */
function FocusCard() {
  const focus = useFocus();
  const { pathname } = useLocation();
  // What's typed in the custom box, or null when it isn't open.
  const [draft, setDraft] = useState(null);
  if (!focus) return null;

  const { session, setup } = focus;
  const onFocusPage = pathname === "/focus";

  if (session) {
    const isBreak = session.phase === "break";
    const total = isBreak ? session.breakMinutes : session.minutes;
    const count = session.count || 0;

    return (
      <section className="panel focus-card" aria-label="Focus timer">
        <div className="focus-card-in">
          <div className="focus-window">
            <Sky progress={secondsProgress(focus.remaining, total)} isBreak={isBreak} lap={isBreak ? count - 1 : count} />
            <p className="focus-window-time">
              <strong>{formatClock(focus.remaining)}</strong>
              {session.paused ? "Paused" : isBreak ? "Break" : "Focusing"}
            </p>
          </div>

          <div className="focus-card-side">
            <div>
              <h3 className="focus-card-what">{isBreak ? `${total} minute break` : session.subject || "Focus"}</h3>
              <p className="panel-note">
                Session {count + (isBreak ? 0 : 1)}
                {isBreak ? " done" : `, ${total} minutes`}
              </p>
            </div>
            <div className="focus-card-controls">
              <button type="button" className="btn btn-primary" onClick={focus.open}>
                <FiMaximize2 aria-hidden="true" /> Full screen
              </button>
              <button
                type="button"
                className="btn"
                onClick={focus.toggle}
                aria-label={session.paused ? "Resume" : "Pause"}
                title={session.paused ? "Resume" : "Pause"}
              >
                {session.paused ? <FiPlay /> : <FiPause />}
              </button>
              <button type="button" className="btn" onClick={focus.stop} aria-label="End session" title="End session">
                <FiSquare />
              </button>
            </div>
            <Today focus={focus} onFocusPage={onFocusPage} />
          </div>
        </div>
      </section>
    );
  }

  const setMinutes = (minutes) => {
    setDraft(null);
    focus.setSetup({ minutes });
  };

  return (
    <section className="panel focus-card" aria-label="Focus timer">
      <div className="focus-card-in">
        <div className="focus-window is-dial">
          <Sky progress={dialProgress(setup.minutes)} />
          <input
            type="range"
            className="focus-dial"
            {...DIAL}
            value={setup.minutes}
            aria-label="Length"
            aria-valuetext={`${setup.minutes} minutes`}
            onChange={(event) => setMinutes(Number(event.target.value))}
          />

          {draft === null ? (
            <button
              type="button"
              className="focus-length"
              aria-label={`${setup.minutes} minutes. Set a custom length`}
              onClick={() => setDraft(PRESETS.includes(setup.minutes) ? "" : String(setup.minutes))}
            >
              <span>
                <strong>{setup.minutes}</strong> min
              </span>
              <small>Custom</small>
            </button>
          ) : (
            <label className="focus-length">
              <span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max={MAX_MINUTES}
                  placeholder={String(setup.minutes)}
                  autoFocus
                  aria-label="Minutes"
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    const minutes = cleanMinutes(event.target.value);
                    if (minutes) focus.setSetup({ minutes });
                  }}
                  onBlur={() => setDraft(null)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />{" "}
                min
              </span>
              <small>1 to {MAX_MINUTES}</small>
            </label>
          )}

          <div className="focus-presets" role="group" aria-label="Common lengths">
            {PRESETS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                className={`chip ${setup.minutes === minutes && draft === null ? "active" : ""}`}
                style={{ left: `${sunAt(dialProgress(minutes)).x}%` }}
                aria-pressed={setup.minutes === minutes && draft === null}
                aria-label={`${minutes} minutes`}
                onClick={() => setMinutes(minutes)}
              >
                {minutes}
              </button>
            ))}
          </div>
        </div>

        <div className="focus-card-side">
          <label className="focus-subject">
            <span className="panel-title">What are you studying?</span>
            <input
              placeholder="Optional"
              value={setup.subject}
              maxLength={80}
              onChange={(event) => focus.setSetup({ subject: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter") focus.start();
              }}
            />
          </label>
          <button type="button" className="btn btn-primary focus-card-start" data-tip="focus" onClick={() => focus.start()}>
            <FiPlay aria-hidden="true" /> Start focus
          </button>
          <Today focus={focus} onFocusPage={onFocusPage} />
        </div>
      </div>
    </section>
  );
}

export default FocusCard;
