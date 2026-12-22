import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiChevronDown, FiClock, FiMaximize, FiMinimize, FiPause, FiPlay, FiSquare, FiSun } from "react-icons/fi";

import { useFocus } from "../../hooks/useFocus";
import { formatClock, formatMinutes } from "../../utils/focusTimer";
import { toDateKey } from "../../utils/dateKeys";
import FlipCard from "./FlipCard";
import Sky from "./Sky";
import SoundPicker from "./SoundPicker";
import { secondsProgress } from "./sunPath";
import "../../styles/focus.css";

const STYLES = [
  [1, "Landscape", <FiSun key="sun" />],
  [2, "Flip clock", <FiClock key="clock" />],
];

/** In the flip style the controls fade after this long without a touch. */
const CALM_AFTER_MS = 3500;

const canFullscreen = () => typeof document !== "undefined" && Boolean(document.fullscreenEnabled);

const pad = (n) => String(n).padStart(2, "0");

/** The two cards: minutes (up to 99) and seconds. */
const flipCards = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return [pad(Math.floor(total / 60)), pad(total % 60)];
};

const endsAt = (ms) =>
  new Date(Date.now() + ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/**
 * The full-screen timer, in two faces:
 *
 *  1, Landscape: the sun crosses from one ridge to the other over the length
 *     of the session, with the time set large on the hill below. The break is
 *     dusk.
 *  2, Flip clock: split-flap cards that flip as the seconds change. In
 *     landscape it fills the screen like StandBy, and the controls fade away
 *     until the screen is touched.
 *
 * Both are laid out for portrait and landscape at every phone size.
 */
function FocusScreen() {
  const focus = useFocus();
  const { session, view, style } = focus || {};
  const visible = Boolean(focus && view === "full" && session);
  const [calm, setCalm] = useState(false);
  const [isFull, setIsFull] = useState(false);
  const calmTimer = useRef(null);

  const wake = useCallback(() => {
    setCalm(false);
    clearTimeout(calmTimer.current);
    calmTimer.current = setTimeout(() => setCalm(true), CALM_AFTER_MS);
  }, []);

  const leaveFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  };

  const minimize = () => {
    leaveFullscreen();
    focus.minimize();
  };

  const cancel = () => {
    leaveFullscreen();
    focus.stop();
  };

  useEffect(() => {
    if (!visible) return undefined;
    const onKey = (event) => {
      if (event.target.closest?.("input, textarea, select")) return;
      if (event.key === "Escape" && !document.fullscreenElement) focus.minimize();
      if (event.key === " ") {
        event.preventDefault();
        focus.toggle();
      }
    };
    const onFull = () => setIsFull(Boolean(document.fullscreenElement));
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFull);
    document.body.classList.add("is-focusing");
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFull);
      document.body.classList.remove("is-focusing");
    };
  }, [visible, focus]);

  // The calm timer starts whenever the screen opens; any touch restarts it.
  useEffect(() => {
    if (!visible) return undefined;
    const timer = setTimeout(wake, 0);
    return () => {
      clearTimeout(timer);
      clearTimeout(calmTimer.current);
    };
  }, [visible, wake]);

  if (!visible) return null;

  const isBreak = session.phase === "break";
  const totalMinutes = isBreak ? session.breakMinutes : session.minutes;
  const remaining = focus.remaining;
  const today = focus.log[toDateKey(new Date())] || { minutes: 0, sessions: 0 };
  const count = session.count || 0;
  // Which of the four before a long break; on a break, the one just done.
  const sessionNo = ((count - (isBreak ? 1 : 0)) % 4) + 1;
  const label = isBreak ? (session.longBreak ? "Long break" : "Break") : session.subject || "Focus";
  const ends = session.paused ? "Paused" : `Ends at ${endsAt(remaining)}`;
  // Only the flip clock goes quiet, and only while it is actually running.
  const quiet = style === 2 && calm && !session.paused;

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {});
  };

  const cards = flipCards(remaining);

  return createPortal(
    <div
      className={`focus-screen focus-style-${style} ${isBreak ? "is-break" : ""} ${quiet ? "is-quiet" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Focus timer"
      onPointerDown={wake}
    >
      <Sky progress={secondsProgress(remaining, totalMinutes)} isBreak={isBreak} lap={isBreak ? count - 1 : count} />

      <header className="focus-top">
        <div className="focus-top-left">
          <button type="button" className="focus-icon-btn" onClick={minimize} aria-label="Minimise timer" title="Minimise">
            <FiChevronDown />
          </button>
          {style === 2 ? (
            <button type="button" className="focus-icon-btn" onClick={cancel} aria-label="End session" title="End session">
              <FiSquare />
            </button>
          ) : null}
        </div>
        <span className="focus-top-label">
          Session {sessionNo} of 4{isBreak ? " done" : ""}
        </span>
        <div className="focus-top-right">
          {style === 2 ? (
            <button
              type="button"
              className="focus-icon-btn is-main"
              onClick={focus.toggle}
              aria-label={session.paused ? "Resume" : "Pause"}
              title={session.paused ? "Resume" : "Pause"}
            >
              {session.paused ? <FiPlay /> : <FiPause />}
            </button>
          ) : null}
          <SoundPicker />
          {canFullscreen() ? (
            <button type="button" className="focus-icon-btn" onClick={toggleFullscreen} aria-label={isFull ? "Exit full screen" : "Full screen"} title={isFull ? "Exit full screen" : "Full screen"}>
              {isFull ? <FiMinimize /> : <FiMaximize />}
            </button>
          ) : null}
          <div className="focus-style" role="group" aria-label="Timer style">
            {STYLES.map(([value, name, icon]) => (
              <button
                key={value}
                type="button"
                className={style === value ? "is-active" : ""}
                aria-pressed={style === value}
                aria-label={name}
                title={name}
                onClick={() => focus.setStyle(value)}
              >
                {icon}
              </button>
            ))}
          </div>
        </div>
      </header>

      {style === 1 ? (
        <div className="focus-land">
          <div className="focus-read">
            <p className="focus-what">{label}</p>
            <strong className="focus-time">{formatClock(remaining)}</strong>
            <p className="focus-ends">{ends}</p>
          </div>

          <div className="focus-act">
            <div className="focus-buttons">
              <button type="button" className="btn" onClick={cancel}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={focus.toggle}>
                {session.paused ? "Resume" : "Pause"}
              </button>
            </div>
            <button type="button" className="focus-early" onClick={focus.skip}>
              {isBreak ? "Skip break" : "Finish early and take a break"}
            </button>
            <p className="focus-sofar">
              {formatMinutes(today.minutes)} today, {today.sessions} {today.sessions === 1 ? "session" : "sessions"}
            </p>
          </div>
        </div>
      ) : (
        <div className="focus-b">
          <p className="focus-b-line">{label}</p>
          <div className="focus-flip" role="timer" aria-label={`${formatClock(remaining)} left`}>
            {cards.map((value, i) => (
              <FlipCard key={i} value={value} />
            ))}
          </div>
          <p className="focus-b-line">{ends}</p>
        </div>
      )}
    </div>,
    document.body
  );
}

export default FocusScreen;
