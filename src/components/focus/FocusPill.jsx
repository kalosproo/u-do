import { useLocation } from "react-router-dom";
import { FiPause, FiPlay } from "react-icons/fi";

import { useFocus } from "../../hooks/useFocus";
import { formatClock } from "../../utils/focusTimer";
import { ARC, secondsProgress, sunAt } from "./sunPath";

/** Pages whose Focus card already shows the running timer. */
const HAS_CARD = ["/", "/focus"];

/**
 * The timer, small, while you're elsewhere in the app: the sun on its arc and
 * the time left. Tap it to go back to the full screen.
 */
function FocusPill() {
  const focus = useFocus();
  const { pathname } = useLocation();
  if (!focus?.session || focus.view === "full" || HAS_CARD.includes(pathname)) return null;

  const { session } = focus;
  const isBreak = session.phase === "break";
  const sun = sunAt(secondsProgress(focus.remaining, isBreak ? session.breakMinutes : session.minutes));

  return (
    <div className={`focus-pill ${session.paused ? "is-paused" : ""}`} role="status">
      <button type="button" className="focus-pill-open" onClick={focus.open} aria-label="Open focus timer">
        <svg viewBox="0 6 100 64" aria-hidden="true">
          <path d={ARC} />
          <circle cx={sun.x} cy={sun.y} r="10" />
        </svg>
        <strong>{formatClock(focus.remaining)}</strong>
        <span className="focus-pill-label">{isBreak ? "Break" : session.subject || "Focus"}</span>
      </button>
      <button type="button" className="focus-pill-toggle" onClick={focus.toggle} aria-label={session.paused ? "Resume" : "Pause"}>
        {session.paused ? <FiPlay /> : <FiPause />}
      </button>
    </div>
  );
}

export default FocusPill;
