import { useMemo, useState } from "react";
import { FiShare2, FiX } from "react-icons/fi";

import { useFocus } from "../hooks/useFocus";
import { formatMinutes } from "../utils/focusTimer";
import { formatMoney } from "../utils/money";
import { monthlyReport, reportMonthFor } from "../utils/monthlyReport";

const dismissKey = (uid, month) => `u_do_month_dismissed_${uid}_${month.start}`;

const readDismissed = (uid, month) => {
  try {
    return localStorage.getItem(dismissKey(uid, month)) === "1";
  } catch {
    return false;
  }
};

/**
 * Last month as a short letter, on the 1st to the 3rd. Counted from the person's
 * own records; closing it hides it until next month.
 */
function MonthlyReport({ uid, tasks, habits, plans, expenses }) {
  const focus = useFocus();
  const [month] = useState(() => reportMonthFor());
  const [hidden, setHidden] = useState(() => (month ? readDismissed(uid, month) : true));
  const [note, setNote] = useState("");

  const report = useMemo(
    () => (month ? monthlyReport({ tasks, habits, plans, expenses }, month, focus?.log) : null),
    [month, tasks, habits, plans, expenses, focus?.log]
  );

  if (!month || hidden || !report || report.empty) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(dismissKey(uid, month), "1");
    } catch {
      /* Hidden for this visit anyway. */
    }
    setHidden(true);
  };

  const share = async () => {
    const text = [
      `My ${month.label} on U.Do:`,
      `${report.tasksDone} tasks finished`,
      `${formatMinutes(report.focusMinutes)} focused${report.topSubject ? `, mostly ${report.topSubject.name}` : ""}`,
      `${report.checkIns} habit check-ins`,
    ].join("\n");
    try {
      if (navigator.share) {
        await navigator.share({ title: `My ${month.label} on U.Do`, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setNote("Copied. Paste it anywhere.");
    } catch (error) {
      if (error?.name !== "AbortError") setNote("Couldn't share right now.");
    }
  };

  const { topSubject, topHabit, focusChange } = report;

  return (
    <section className="panel lookback" aria-label="Monthly report">
      <p className="lookback-when">Monthly report</p>
      <h2>Your {month.label}.</h2>
      <button type="button" className="btn btn-icon lookback-close" onClick={dismiss} aria-label="Hide until next month">
        <FiX />
      </button>

      <p>
        You finished <strong>{report.tasksDone} {report.tasksDone === 1 ? "task" : "tasks"}</strong>
        {report.focusMinutes ? <> and focused for <strong>{formatMinutes(report.focusMinutes)}</strong></> : null}
        {topSubject ? <>, mostly on {topSubject.name} ({formatMinutes(topSubject.minutes)})</> : null}.
        {focusChange ? <> That is {Math.abs(focusChange)}% {focusChange > 0 ? "more" : "less"} focus than the month before.</> : null}
      </p>
      <p>
        {report.checkIns ? <>You ticked off habits <strong>{report.checkIns === 1 ? "once" : `${report.checkIns} times`}</strong>{topHabit ? <>, most often {topHabit.title} ({topHabit.count} {topHabit.count === 1 ? "day" : "days"})</> : null}. </> : null}
        {report.plansTotal ? <>You kept <strong>{report.plansDone} of {report.plansTotal}</strong> plans. </> : null}
        {report.hasMoney ? <><strong>{formatMoney(report.moneyIn)}</strong> came in and <strong>{formatMoney(report.moneyOut)}</strong> went out.</> : null}
      </p>

      <div className="lookback-actions">
        <button type="button" className="btn btn-sm" onClick={share}>
          <FiShare2 /> Share my month
        </button>
        {note ? <span className="panel-note" role="status">{note}</span> : null}
      </div>
    </section>
  );
}

export default MonthlyReport;
