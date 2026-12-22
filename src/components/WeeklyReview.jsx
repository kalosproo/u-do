import { useMemo, useState } from "react";
import { FiShare2, FiX } from "react-icons/fi";

import { reviewWeekFor, weeklyReview } from "../utils/weeklyReview";
import { formatMoney } from "../utils/money";

const dismissKey = (uid, week) => `u_do_review_dismissed_${uid}_${week.start}`;

const readDismissed = (uid, week) => {
  try {
    return localStorage.getItem(dismissKey(uid, week)) === "1";
  } catch {
    return false;
  }
};

const rangeLabel = (week) => {
  const fmt = (key) =>
    new Date(`${key}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return `${fmt(week.start)} to ${fmt(week.end)}`;
};

/**
 * Sunday's (and Monday's) look back at the week. Every figure is counted from
 * the person's own records; a quiet week says so instead of celebrating zeros.
 * Closing it hides it until next week, on this device.
 */
function WeeklyReview({ uid, tasks, habits, plans, expenses }) {
  const [week] = useState(() => reviewWeekFor());
  const [hidden, setHidden] = useState(() => (week ? readDismissed(uid, week) : true));
  const [note, setNote] = useState("");

  const review = useMemo(
    () => (week ? weeklyReview({ tasks, habits, plans, expenses }, week) : null),
    [week, tasks, habits, plans, expenses]
  );

  if (!week || hidden || !review) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(dismissKey(uid, week), "1");
    } catch {
      /* Hidden for this visit anyway. */
    }
    setHidden(true);
  };

  const share = async () => {
    const text = [
      `My week on U.Do (${rangeLabel(week)}):`,
      `${review.tasksDone} tasks finished`,
      `${review.checkIns} habit check-ins${review.topHabit ? `, most: ${review.topHabit.title}` : ""}`,
      review.plansTotal ? `${review.plansDone} of ${review.plansTotal} plans kept` : null,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      if (navigator.share) {
        await navigator.share({ title: "My week on U.Do", text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setNote("Copied. Paste it anywhere.");
    } catch (error) {
      if (error?.name !== "AbortError") setNote("Couldn't share right now.");
    }
  };

  const times = (n) => (n === 1 ? "once" : `${n} times`);

  return (
    <section className="panel lookback" aria-label="Weekly review">
      <p className="lookback-when">{week.isPast ? "Last week" : "This week"}, {rangeLabel(week)}</p>
      <h2>{review.empty ? "A quiet week." : review.tasksDone + review.checkIns >= 10 ? "A strong week." : "Your week, in short."}</h2>
      <button type="button" className="btn btn-icon lookback-close" onClick={dismiss} aria-label="Hide until next week">
        <FiX />
      </button>

      {review.empty ? (
        <p>Nothing logged this week. A fresh one starts Monday, and one task is enough to begin.</p>
      ) : (
        <>
          <p>
            You finished <strong>{review.tasksDone} {review.tasksDone === 1 ? "task" : "tasks"}</strong>
            {review.checkIns ? <> and ticked off habits <strong>{times(review.checkIns)}</strong></> : null}
            {review.topHabit ? <>, most often {review.topHabit.title} ({review.topHabit.count} {review.topHabit.count === 1 ? "day" : "days"})</> : null}.
            {review.plansTotal ? <> You kept <strong>{review.plansDone} of {review.plansTotal}</strong> plans.</> : null}
            {review.hasMoney ? <> <strong>{formatMoney(review.moneyIn)}</strong> came in and <strong>{formatMoney(review.moneyOut)}</strong> went out.</> : null}
          </p>
          <div className="lookback-actions">
            <button type="button" className="btn btn-sm" onClick={share}>
              <FiShare2 /> Share my week
            </button>
            {note ? <span className="panel-note" role="status">{note}</span> : null}
          </div>
        </>
      )}
    </section>
  );
}

export default WeeklyReview;
