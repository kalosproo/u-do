import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { FiCheck, FiPlus, FiTrash2 } from "react-icons/fi";
import { useAuth } from "../hooks/useAuth";
import { useAuthGuard } from "../hooks/useAuthGuard";
import { formatShortDate, fromDateKey, toDateKey } from "../utils/dateKeys";
import { clearHabits, createHabit, deleteHabit, fetchHabits, setHabitLogs } from "../services/habits";
import ClearDataButton from "../components/ClearDataButton";
import { Link } from "react-router-dom";
import FriendStreaks from "../components/FriendStreaks";
import PageMenu, { PageMenuLabel } from "../components/PageMenu";
import {
  getHabitStreakSnapshot,
  getLastDateKeys,
  getRecentWindowKeys,
  getWindowKeyForDate,
} from "../utils/streaks";
import { celebrate } from "../utils/feedback";
import "../styles/habits.css";

const FILTER_OPTIONS = [
  ["all", "All"],
  ["daily", "Daily"],
  ["weekly", "Weekly"],
];

// How far back the completion rate looks, counted in windows for that frequency.
const RATE_WINDOW_COUNT = { daily: 30, weekly: 12 };

// The ridge covers five weeks; phones show the last two of them.
const RIDGE_DAYS = 35;
// How much of the remaining height a kept day climbs, and a missed one loses.
const RIDGE_CLIMB = { daily: 0.2, weekly: 0.06 };

const STATE_LABEL = {
  onTrack: "On track",
  grace: "Due",
  frozen: "Freeze used",
  broken: "Broken",
  recovery: "Recoverable",
};

const getMonthCells = (baseDate) => {
  const year = baseDate.getFullYear();
  const month = baseDate.getMonth();
  const startWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < startWeekday; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(toDateKey(new Date(year, month, day)));

  return cells;
};

const isCompletedOn = (habit, dateKey) => Boolean(habit.logs?.[dateKey]);

// Collapse every ticked date into the window it belongs to: the day itself for
// daily habits, the ISO week for weekly ones.
const getCompletedWindows = (habit, frequency) => {
  const completed = new Set();

  Object.entries(habit.logs || {}).forEach(([dateKey, done]) => {
    if (!done) return;
    completed.add(getWindowKeyForDate(fromDateKey(dateKey), frequency));
  });

  return completed;
};

const getCompletionRate = (completedWindows, frequency, today) => {
  const count = RATE_WINDOW_COUNT[frequency] || RATE_WINDOW_COUNT.daily;
  const done = getRecentWindowKeys(frequency, count, today).filter((key) =>
    completedWindows.has(key)
  ).length;

  return Math.round((done / count) * 100);
};

/**
 * The last five weeks of a habit as a landscape: each kept day climbs, each
 * missed one falls away, so a full month becomes a hill. Returns the skyline
 * and the stretches of days under it, by what happened on them.
 */
const buildRidge = (completedWindows, frequency, currentStreak, today) => {
  // Starts further back than it shows, so the left edge is already at its height.
  const windows = getLastDateKeys(RIDGE_DAYS * 3, today).map((key) =>
    getWindowKeyForDate(fromDateKey(key), frequency)
  );
  const currentWindow = windows.at(-1);
  // Every miss since the streak began is one it survived, by grace or by freeze.
  const streakStart = currentStreak ? [...completedWindows].sort().at(-currentStreak) : null;

  const kindOf = (key) => {
    if (key === currentWindow) return "now";
    if (completedWindows.has(key)) return "kept";
    return streakStart && key > streakStart ? "held" : "missed";
  };

  const climb = RIDGE_CLIMB[frequency] || RIDGE_CLIMB.daily;
  let height = 0;
  const heights = windows.map((key) => {
    const kind = kindOf(key);
    height += climb * ((kind === "kept" || kind === "now" ? 1 : 0) - height);
    return height;
  });

  const runs = [];
  windows.slice(-RIDGE_DAYS).forEach((key, day) => {
    const kind = kindOf(key);
    if (runs.at(-1)?.kind === kind) runs.at(-1).days += 1;
    else runs.push({ kind, day, days: 1 });
  });

  const points = heights
    .slice(-RIDGE_DAYS)
    .map((value, day) => [day * 10 + 5, Math.round(88 - 86 * value ** 2.2)]);
  const curves = points.slice(0, -1).map(([x, y], index) => {
    const [nextX, nextY] = points[index + 1];
    return `Q${x} ${y} ${(x + nextX) / 2} ${(y + nextY) / 2}`;
  });

  return {
    runs,
    skyline: `M0 100V${points[0][1]}${curves.join("")}L350 ${points.at(-1)[1]}V100Z`,
  };
};

const getRidgeWeeks = (today) =>
  getLastDateKeys(RIDGE_DAYS, today)
    .map((dateKey, day) => ({ dateKey, day }))
    .filter(({ dateKey, day }) => fromDateKey(dateKey).getDay() === 1 && day < RIDGE_DAYS - 8);

function Ridge({ runs, skyline, weeks, done }) {
  const clipId = useId();

  return (
    <div className="habit-ridge" aria-hidden>
      <svg viewBox="0 0 350 100" preserveAspectRatio="none">
        <clipPath id={clipId}>
          <path d={skyline} />
        </clipPath>
        <g clipPath={`url(#${clipId})`}>
          {runs
            .filter(({ kind }) => kind !== "missed")
            .map(({ kind, day, days }) => (
              <rect
                key={day}
                className={`is-${kind}`}
                x={day * 10 + (kind === "now" ? 1.5 : 0)}
                width={days * 10 - (kind === "now" ? 1.5 : 0)}
                height="100"
              />
            ))}
          {done ? (
            <rect
              className="is-today"
              x={runs.at(-1).day * 10 - 0.5}
              width={runs.at(-1).days * 10 + 0.5}
              height="100"
            />
          ) : null}
        </g>
        <path className="habit-ridge-weeks" d={weeks.map(({ day }) => `M${day * 10} 0V100`).join("")} />
      </svg>
    </div>
  );
}

function Habits() {
  const { user } = useAuth();
  const requireUser = useAuthGuard();

  const [habits, setHabits] = useState([]);
  const [loaded, setLoaded] = useState(false);
  // The habit being ticked, so only that row plays the moment.
  const [tickedId, setTickedId] = useState("");
  const [title, setTitle] = useState("");
  const [frequency, setFrequency] = useState("daily");
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");

  const today = useMemo(() => new Date(), []);
  const todayKey = toDateKey(today);

  const loadHabits = useCallback(async () => {
    if (!user) return;
    setHabits(await fetchHabits(user));
    setLoaded(true);
  }, [user]);

  // Deferred a tick: loading sets state, and React warns about doing that
  // synchronously inside an effect. Every page in the app loads this way.
  useEffect(() => {
    const timer = setTimeout(loadHabits, 0);
    return () => clearTimeout(timer);
  }, [loadHabits]);

  const addHabit = async () => {
    const currentUser = requireUser();
    if (!currentUser || !title.trim()) return;

    try {
      await createHabit(currentUser.uid, { title: title.trim(), frequency });
      setTitle("");
      setFrequency("daily");
      setError("");
      loadHabits();
    } catch (addError) {
      setError(addError?.message || "Couldn't add that habit.");
    }
  };

  const toggleCurrentWindow = async (habit) => {
    const currentUser = requireUser();
    if (!currentUser) return;

    const habitFrequency = habit.frequency || "daily";
    const windowKey = getWindowKeyForDate(today, habitFrequency);
    const nextLogs = { ...(habit.logs || {}) };

    const inCurrentWindow = (dateKey) =>
      getWindowKeyForDate(fromDateKey(dateKey), habitFrequency) === windowKey;

    const alreadyDone = Object.keys(nextLogs).some(
      (dateKey) => nextLogs[dateKey] && inCurrentWindow(dateKey)
    );

    if (alreadyDone) {
      // A weekly habit may have been ticked on any day of the week, so untick
      // clears the whole window rather than just today.
      Object.keys(nextLogs).forEach((dateKey) => {
        if (inCurrentWindow(dateKey)) delete nextLogs[dateKey];
      });
      setTickedId("");
    } else {
      nextLogs[todayKey] = true;
      setTickedId(habit.id);
      celebrate();
    }

    // Tick it on screen first so it feels immediate, then persist.
    const showLogs = (logs) =>
      setHabits((current) => current.map((item) => (item.id === habit.id ? { ...item, logs } : item)));
    showLogs(nextLogs);

    try {
      await setHabitLogs(currentUser.uid, habit.id, nextLogs);
      setError("");
      loadHabits();
    } catch (toggleError) {
      showLogs(habit.logs);
      setTickedId("");
      setError(toggleError?.message || "Couldn't save that. Check your connection.");
    }
  };

  const removeHabit = async (habit) => {
    const currentUser = requireUser();
    if (!currentUser) return;
    if (!window.confirm(`Delete "${habit.title}"? Its history goes too.`)) return;

    try {
      await deleteHabit(currentUser.uid, habit.id);
      setError("");
      loadHabits();
    } catch (removeError) {
      setError(removeError?.message || "Couldn't delete that habit.");
    }
  };

  const enrichedHabits = useMemo(
    () =>
      habits
        .filter((habit) => (filter === "all" ? true : habit.frequency === filter))
        .map((habit) => {
          const habitFrequency = habit.frequency || "daily";
          const completedWindows = getCompletedWindows(habit, habitFrequency);
          const snapshot = getHabitStreakSnapshot(habit, today);
          const currentWindow = getWindowKeyForDate(today, habitFrequency);

          return {
            ...habit,
            frequency: habitFrequency,
            unit: habitFrequency === "weekly" ? "week" : "day",
            completedNow: completedWindows.has(currentWindow),
            streak: snapshot.currentStreak,
            bestStreak: snapshot.bestStreak,
            streakState: snapshot.streakState,
            lastDone: snapshot.lastCompletedDate,
            rateWindows: RATE_WINDOW_COUNT[habitFrequency] || RATE_WINDOW_COUNT.daily,
            completionRate: getCompletionRate(completedWindows, habitFrequency, today),
            ridge: buildRidge(completedWindows, habitFrequency, snapshot.currentStreak, today),
          };
        }),
    [filter, habits, today]
  );

  const monthCells = useMemo(() => getMonthCells(today), [today]);
  const ridgeWeeks = useMemo(() => getRidgeWeeks(today), [today]);

  const summary = useMemo(() => {
    const doneNow = enrichedHabits.filter((habit) => habit.completedNow).length;
    const best = enrichedHabits.reduce(
      (top, habit) => (habit.streak > top.streak ? habit : top),
      { streak: 0, unit: "day" }
    );
    const average = enrichedHabits.length
      ? Math.round(
          enrichedHabits.reduce((total, habit) => total + habit.completionRate, 0) /
            enrichedHabits.length
        )
      : 0;

    return { doneNow, total: enrichedHabits.length, best, average };
  }, [enrichedHabits]);

  const monthlyProgress = useMemo(() => {
    const keys = monthCells.filter(Boolean).filter((key) => key <= todayKey);
    if (!keys.length) return 0;

    const complete = keys.filter((key) => habits.some((habit) => isCompletedOn(habit, key))).length;
    return Math.round((complete / keys.length) * 100);
  }, [habits, monthCells, todayKey]);

  const allDone = summary.total > 0 && summary.doneNow === summary.total;
  const allWeekly = enrichedHabits.every((habit) => habit.frequency === "weekly");
  const dailyCount = habits.filter((habit) => habit.frequency !== "weekly").length || 1;

  return (
    <section className="page habits-page settle">
      <header className="page-head">
        <div className="page-head-row">
          <h1 className="page-title">Habits</h1>

          <PageMenu label="Habit actions">
            <PageMenuLabel>Danger zone</PageMenuLabel>
            <ClearDataButton
              label="Clear habits"
              noun="habits"
              count={habits.length}
              clear={clearHabits}
              onCleared={loadHabits}
            />
          </PageMenu>
        </div>

        <div className="habits-tally" aria-live="polite">
          {summary.total ? (
            <>
              <p key={allDone} className={`habits-now ${allDone && tickedId ? "is-fresh" : ""}`}>
                {allDone
                  ? `${{ 1: "Done", 2: "Both done" }[summary.total] || `All ${summary.total} done`}. The rest of the ${
                      allWeekly ? "week" : "day"
                    } is yours.`
                  : `${summary.doneNow} of ${summary.total} done`}
              </p>
              <p className="habits-facts">
                Longest streak{" "}
                <strong>
                  {summary.best.streak} {summary.best.unit}
                  {summary.best.streak === 1 ? "" : "s"}
                </strong>
                , <strong>{summary.average}%</strong> kept on average, something done on{" "}
                <strong>{monthlyProgress}%</strong> of days this month.
              </p>
            </>
          ) : null}
        </div>
      </header>

      <section className="panel habits-sheet" aria-label="Your habits">
        <div className="habits-sheet-head">
          <div className="habits-filter">
            {FILTER_OPTIONS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`chip ${filter === value ? "active" : ""}`}
                onClick={() => {
                  setFilter(value);
                  setTickedId("");
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {enrichedHabits.some((habit) => habit.ridge.runs.some((run) => run.kind === "held")) ? (
            <span className="habits-key">Streak kept</span>
          ) : null}

          {enrichedHabits.length ? (
            <div className="habits-weeks" aria-hidden>
              <div>
                {ridgeWeeks.map(({ dateKey, day }) => (
                  <span key={dateKey} style={{ left: `${(day / RIDGE_DAYS) * 100}%` }}>
                    {formatShortDate(dateKey, today)}
                  </span>
                ))}
                <span className="is-today">Today</span>
              </div>
            </div>
          ) : null}
        </div>

        {error ? (
          <p className="page-error" role="alert">
            {error}
          </p>
        ) : null}

        {enrichedHabits.length ? (
          <ul className="habits-list">
            {enrichedHabits.map((habit) => (
              <li
                key={habit.id}
                className={`habit ${habit.completedNow ? "is-done" : ""} ${
                  habit.id === tickedId ? "is-ticked" : ""
                }`}
              >
                <button
                  type="button"
                  className="habit-tick"
                  onClick={() => toggleCurrentWindow(habit)}
                  aria-label={`${habit.completedNow ? "Untick" : "Tick"} ${habit.title}`}
                >
                  <FiCheck aria-hidden />
                </button>

                <div className="habit-body">
                  <span className="habit-name">{habit.title}</span>
                  <span className="habit-rate">
                    {habit.lastDone
                      ? `${habit.completionRate}% of ${habit.rateWindows} ${habit.unit}s`
                      : `New, ${habit.frequency}`}
                  </span>
                </div>

                <Ridge {...habit.ridge} weeks={ridgeWeeks} done={habit.completedNow} />

                <div className={`habit-streak is-${habit.streakState}`}>
                  <span className="habit-streak-figure">
                    <strong key={habit.streak}>{habit.streak}</strong> {habit.unit}
                    {habit.streak === 1 ? "" : "s"}
                  </span>
                  <span className="habit-state">
                    {habit.streakState === "broken" && habit.bestStreak
                      ? `Broken, best ${habit.bestStreak}`
                      : STATE_LABEL[habit.streakState] || habit.streakState}
                  </span>
                </div>

                <button
                  type="button"
                  className="habit-delete"
                  onClick={() => removeHabit(habit)}
                  aria-label={`Delete ${habit.title}`}
                >
                  <FiTrash2 />
                </button>
              </li>
            ))}
          </ul>
        ) : loaded ? (
          <div className="habits-empty">
            <svg viewBox="0 0 350 100" preserveAspectRatio="none" aria-hidden>
              <path className="is-ground" d="M0 99H350" />
              <path d="M0 97C70 96 80 60 128 58C160 57 164 74 190 70C240 62 262 12 350 8" />
            </svg>
            <p>
              {habits.length
                ? `No ${filter} habits yet.`
                : "No habits yet. Add one small enough to do on a bad day, like ten pages or a short walk. Every day you tick builds the hill."}
            </p>
          </div>
        ) : (
          <div className="habits-loading" role="status">
            <span className="sr-only">Loading habits</span>
            <i />
            <i />
            <i />
          </div>
        )}

        <div className="habit-add">
          <FiPlus aria-hidden />
          <input
            placeholder="Add a habit"
            aria-label="New habit"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addHabit();
            }}
          />
          <select value={frequency} onChange={(e) => setFrequency(e.target.value)} aria-label="Frequency">
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
          <button type="button" className={`btn ${title.trim() ? "btn-primary" : ""}`} onClick={addHabit}>
            Add
          </button>
        </div>
      </section>

      <div className="habits-below">
        <section className="panel habits-month">
          <h2 className="panel-title">
            {today.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
          </h2>

          <div className="habits-month-grid" aria-hidden>
            {["S", "M", "T", "W", "T", "F", "S"].map((day, index) => (
              <span key={`${day}-${index}`} className="is-weekday">
                {day}
              </span>
            ))}
            {monthCells.map((dateKey, index) => {
              if (!dateKey) return <span key={`empty-${index}`} />;

              const done = habits.filter((habit) => isCompletedOn(habit, dateKey)).length;

              return (
                <span
                  key={dateKey}
                  className={`habits-day ${dateKey === todayKey ? "is-today" : ""} ${
                    dateKey > todayKey ? "is-future" : ""
                  }`}
                  style={{ "--full": `${Math.min(1, done / dailyCount) * 100}%` }}
                >
                  {Number(dateKey.slice(8))}
                </span>
              );
            })}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Friends&apos; streaks</h2>
            <Link to="/friends" className="panel-note panel-link">
              Manage
            </Link>
          </div>
          <FriendStreaks />
        </section>
      </div>
    </section>
  );
}

export default Habits;
