import { useCallback, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { getDocs } from "firebase/firestore";
import { Link } from "react-router-dom";
import { FiCheck, FiPlus } from "react-icons/fi";
import { createTask, setTaskStatus } from "../services/tasks";
import { listExams } from "../services/exams";
import { listClasses } from "../services/timetable";
import { formatDayLabel, formatRelativeDay, todayKey, toDateKey } from "../utils/dateKeys";
import { quoteFor } from "../utils/quotes";
import { useAuth } from "../hooks/useAuth";
import { fetchExpenses } from "../services/finance";
import { workspaceCollection } from "../services/paths";
import FriendStreaks from "../components/FriendStreaks";
import { CashFlowChart } from "../components/HomeCharts";
import DayArc from "../components/DayArc";
import WeeklyReview from "../components/WeeklyReview";
import MonthlyReport from "../components/MonthlyReport";
import FocusCard from "../components/focus/FocusCard";
import NextClass from "../components/NextClass";
import InstallCard from "../components/InstallCard";
import ExamCountdowns from "../components/ExamCountdowns";
import AchievementWatcher from "../components/AchievementWatcher";
import { useFocus } from "../hooks/useFocus";
import { daysUntil } from "../utils/exams";
import { focusStats } from "../utils/focusStats";
import { monthlyTotals } from "../utils/financeReport";
import { friendlyError } from "../utils/friendlyError";
import { daySentence, timedToday } from "../utils/homeDay";
import { formatMoney } from "../utils/money";
import {
  activityByDay,
  activityWeekGrid,
  financeStats,
  habitStats,
  plannerStats,
  taskStats,
} from "../utils/dashboard";
import { celebrate } from "../utils/feedback";
import "../styles/home.css";

const URGENCY = { high: 0, medium: 1, low: 2 };
const MOTION_OK = "(prefers-reduced-motion: no-preference)";

/** Lets the browser glide everything from the old layout to the new one. */
const glide = (update) => {
  if (!document.startViewTransition || !window.matchMedia(MOTION_OK).matches) {
    update();
    return Promise.resolve();
  }
  return document.startViewTransition(() => flushSync(update)).finished.catch(() => {});
};

const clock = (time) =>
  new Date(`2000-01-01T${time}`).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** "High priority, 2 days late". */
const taskNote = (task, today) => {
  const late = task.dueDate ? -daysUntil(task.dueDate) : 0;
  const when =
    late > 0
      ? `${late} ${late === 1 ? "day" : "days"} late`
      : task.dueDate === today
        ? task.dueTime ? clock(task.dueTime) : "Today"
        : "";
  const priority = task.priority && task.priority !== "medium" ? `${task.priority[0].toUpperCase()}${task.priority.slice(1)} priority` : "";
  return { late: late > 0, text: [priority, priority && when === "Today" ? "today" : when].filter(Boolean).join(", ") };
};

function Skeleton({ rows }) {
  return Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton home-skeleton-row" aria-hidden="true" />);
}

function Home() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(Boolean(user));
  const [tasks, setTasks] = useState([]);
  const [plans, setPlans] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [habits, setHabits] = useState([]);
  const [day, setDay] = useState(null);
  const [error, setError] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [savingTask, setSavingTask] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!user) return;

    const read = async (name) =>
      (await getDocs(workspaceCollection(user.uid, name))).docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));

    try {
      const [nextTasks, nextPlans, nextExpenses, nextHabits] = await Promise.all([
        read("tasks"),
        read("planner"),
        // Same reader as Finance, so the two never disagree about a row.
        fetchExpenses(user.uid),
        read("habits"),
      ]);

      setTasks(nextTasks);
      setPlans(nextPlans);
      setExpenses(nextExpenses);
      setHabits(nextHabits);
      setError("");
    } catch (loadError) {
      setError(friendlyError(loadError, "Couldn't load your day. Your data is safe."));
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Deferred a tick: loading sets state, and React warns about doing that
  // synchronously inside an effect. Every page in the app loads this way.
  useEffect(() => {
    const timer = setTimeout(loadDashboard, 0);
    return () => clearTimeout(timer);
  }, [loadDashboard]);

  // The timetable and exams don't change from Home, so they are read once.
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    Promise.all([listClasses(user.uid).catch(() => []), listExams(user.uid).catch(() => [])]).then(
      ([classes, exams]) => !cancelled && setDay({ classes, exams })
    );
    return () => {
      cancelled = true;
    };
  }, [user]);

  const tasksSummary = useMemo(() => taskStats(tasks), [tasks]);
  const habitsSummary = useMemo(() => habitStats(habits), [habits]);
  const finance = useMemo(() => financeStats(expenses), [expenses]);
  const planner = useMemo(() => plannerStats(plans), [plans]);
  const activity = useMemo(
    () => activityByDay({ habits, expenses, plans }, 364),
    [expenses, habits, plans]
  );
  const { cells: activityCells, weeks: activityWeeks } = useMemo(
    () => activityWeekGrid(activity.cells),
    [activity.cells]
  );
  const cashSeries = useMemo(() => monthlyTotals(expenses, 6), [expenses]);

  const waiting = loading || !day;
  const blank = !loading && !tasks.length && !habits.length && !expenses.length && !plans.length;
  // Offline, Firestore answers with nothing rather than an error, which must
  // not greet someone with years of data as new.
  const failed = blank && (Boolean(error) || !navigator.onLine);
  const isNew = blank && !failed;
  const today = todayKey();
  const todayTasks = useMemo(
    () =>
      tasks
        .filter((task) => task.status !== "done" && (!task.dueDate || task.dueDate <= today))
        .sort(
          (a, b) =>
            (a.dueDate || "9999").localeCompare(b.dueDate || "9999") ||
            (URGENCY[a.priority] ?? 1) - (URGENCY[b.priority] ?? 1)
        )
        .slice(0, 6),
    [tasks, today]
  );
  const placed = useMemo(() => timedToday({ tasks, plans, classes: day?.classes }), [tasks, plans, day]);
  // Still to do first; each row keeps its last seven days beside it.
  const habitRows = useMemo(() => {
    const week = Array.from({ length: 7 }, (_, i) => {
      const date = new Date();
      date.setDate(date.getDate() - 6 + i);
      return toDateKey(date);
    });
    return habitsSummary.rows
      .map((row, i) => ({ ...row, week: week.map((key) => Boolean(habits[i].logs?.[key])) }))
      .sort((a, b) => a.doneThisWindow - b.doneThisWindow)
      .slice(0, 5);
  }, [habits, habitsSummary.rows]);
  const firstName = user?.displayName?.trim()?.split(/\s+/)[0] || "";
  const hour = new Date().getHours();
  // Picked once per visit; quoteFor already keeps it steady for the whole day.
  const [quote] = useState(() => quoteFor());
  const [finishing, setFinishing] = useState(() => new Set());
  const focus = useFocus();
  // The numbers badges are earned from. One object, rebuilt only when they
  // change, so the watcher checks once per change rather than every render.
  const focusLog = focus?.log;
  const badgeStats = useMemo(() => {
    const summary = focusStats(focusLog || {});
    const minutes = Object.values(focusLog || {}).reduce((sum, day) => sum + (day.minutes || 0), 0);
    return {
      tasksDone: tasksSummary.done,
      habitStreak: habitsSummary.longestStreak,
      focusSessions: summary.sessions,
      focusHours: Math.floor(minutes / 60),
      focusStreak: summary.streak,
    };
  }, [focusLog, tasksSummary.done, habitsSummary.longestStreak]);
  const greeting = firstName ? `${hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}, ${firstName}.` : "Welcome back.";

  const addTodayTask = async () => {
    if (!user || !newTaskTitle.trim()) return;
    setSavingTask(true);
    try {
      await createTask(user.uid, { title: newTaskTitle.trim(), dueDate: today, priority: "medium" });
      setNewTaskTitle("");
      await loadDashboard();
    } catch (saveError) {
      setError(friendlyError(saveError, "Couldn't add that task. Try again."));
    } finally { setSavingTask(false); }
  };

  const completeTodayTask = async (task) => {
    if (!user || finishing.has(task.id)) return;
    // The line is struck through before the row folds away, so finishing
    // something is seen rather than the row just vanishing.
    setFinishing((current) => new Set(current).add(task.id));
    celebrate();
    await new Promise((resolve) => setTimeout(resolve, 520));
    const folded = glide(() =>
      setTasks((items) => items.map((item) => (item.id === task.id ? { ...item, status: "done", completed: true } : item)))
    );
    let failure = null;
    try {
      await Promise.all([setTaskStatus(user.uid, task, "done"), folded]);
    } catch (saveError) {
      failure = saveError;
    }
    // Reloading clears the last error, so a failed tick is reported after it.
    await loadDashboard();
    if (failure) setError(friendlyError(failure, "Couldn't complete that task. Try again."));
    setFinishing((current) => new Set([...current].filter((id) => id !== task.id)));
  };

  const addForm = (
    <form className="now-add" onSubmit={(event) => { event.preventDefault(); addTodayTask(); }}>
      <FiPlus aria-hidden="true" />
      <input value={newTaskTitle} onChange={(event) => setNewTaskTitle(event.target.value)} placeholder="Add a task for today" aria-label="Add a task for today" />
      {newTaskTitle.trim() ? (
        <button type="submit" className="btn btn-primary btn-sm" disabled={savingTask}>{savingTask ? "Adding…" : "Add task"}</button>
      ) : null}
    </form>
  );

  const dailyQuote = (
    <figure className="home-quote">
      <blockquote>{quote.text}</blockquote>
      <figcaption>{quote.author}</figcaption>
    </figure>
  );

  const [toDo, overdue, done] = tasksSummary.byStatus;

  return (
    <section className={`page home settle ${finishing.size ? "is-finishing" : ""}`} aria-busy={waiting}>
      <header className="home-head">
        <div>
          <h1 className="home-greeting">{greeting}</h1>
          <p className="home-sentence">
            {waiting ? (
              <span className="skeleton home-skeleton-line"><span className="sr-only">Loading your day</span></span>
            ) : isNew ? (
              "A clear page. Three small steps and it is yours."
            ) : failed ? (
              "Your day hasn't loaded yet."
            ) : (
              daySentence({
                tasks: tasksSummary.overdue + tasksSummary.dueToday,
                habits: habitsSummary.total - habitsSummary.doneNow,
                plans: planner.todayTotal - planner.todayDone,
                exams: day.exams,
              })
            )}
          </p>
        </div>
        <DayArc items={placed} />
      </header>

      {error ? (
        <div className="page-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={loadDashboard}>Try again</button>
        </div>
      ) : null}

      <div className="home-grid">
        <article className="panel now">
          {isNew ? (
            <>
              <h2>Three small things to begin</h2>
              <ol className="first-steps">
                <li>
                  <h3>Write down one task</h3>
                  <p>Anything you want done today.</p>
                  {addForm}
                </li>
                <li>
                  <h3>Pick one habit</h3>
                  <p>Small enough to do every day. Ten pages, one walk.</p>
                  <Link to="/habits" className="btn">Start a habit</Link>
                </li>
                <li>
                  <h3>Note what you last spent</h3>
                  <p>One entry is enough to start seeing where money goes.</p>
                  <Link to="/finance" className="btn">Add a transaction</Link>
                </li>
              </ol>
              {dailyQuote}
            </>
          ) : (
            <>
              <div className="panel-head">
                <h2>{todayTasks.length || loading ? "Start with this" : "Today"}</h2>
                <Link to="/tasks" className="home-link">All tasks</Link>
              </div>

              {loading ? (
                <div className="now-list home-skeleton"><Skeleton rows={4} /></div>
              ) : todayTasks.length ? (
                <ul className="now-list settle">
                  {todayTasks.map((task) => {
                    const note = taskNote(task, today);
                    const ticked = finishing.has(task.id);
                    return (
                      <li
                        key={task.id}
                        className={`now-task ${ticked ? "is-ticked" : ""}`}
                        style={finishing.size ? { viewTransitionName: `task-${task.id}` } : undefined}
                      >
                        <button type="button" className="now-check" onClick={() => completeTodayTask(task)} aria-label={`Complete ${task.title}`}><FiCheck /></button>
                        <span className="now-title"><span className={ticked ? "is-struck" : ""}>{task.title}</span></span>
                        {note.text ? <span className={`now-note ${note.late ? "is-late" : ""}`}>{note.text}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="now-empty">
                  <strong>{failed ? "Your tasks are safe, just out of reach." : "Nothing is pressing."}</strong>
                  <span>{failed ? "They will be back here once this loads." : "Enjoy it, or pick one thing you want done today."}</span>
                </div>
              )}

              {addForm}

              {/* Each count opens the tasks it counts. */}
              {tasksSummary.total ? (
                <div className="now-foot">
                  <div className="now-split" aria-hidden="true">
                    <i className="is-done" style={{ flexGrow: done.count }} />
                    <i style={{ flexGrow: toDo.count }} />
                    <i className="is-late" style={{ flexGrow: overdue.count }} />
                  </div>
                  <Link to="/tasks?filter=done" className="is-done">{done.count} of {tasksSummary.total} done</Link>
                  <Link to="/tasks">{toDo.count} to do</Link>
                  <Link to="/tasks?filter=overdue" className={overdue.count ? "is-late" : ""}>{overdue.count} overdue</Link>
                </div>
              ) : loading ? <div className="skeleton home-skeleton-foot" aria-hidden="true" /> : null}
            </>
          )}
        </article>

        <div className="home-side">
          <InstallCard />

          {failed || isNew ? null : (
            <article className="panel home-day">
              {waiting ? <Skeleton rows={9} /> : (
                <>
                  <NextClass classes={day.classes} />

                  <section>
                    <div className="home-day-head">
                      <h3><Link to="/planner">Plans</Link></h3>
                      {planner.todayTotal ? <span className="panel-note">{planner.todayDone} of {planner.todayTotal} done today</span> : null}
                    </div>
                    {planner.upcoming.map((plan) => (
                      <Link key={plan.id} to="/planner" className="home-row">
                        <span>{plan.title}</span>
                        <small className={plan.date === today ? "is-today" : ""}>{plan.date ? formatRelativeDay(plan.date) : "No date"}</small>
                      </Link>
                    ))}
                    {planner.upcoming.length ? null : (
                      <p className="panel-note">Nothing planned. <Link to="/planner" className="home-link">Plan your week</Link></p>
                    )}
                  </section>

                  <section>
                    <div className="home-day-head">
                      <h3><Link to="/habits">Habits</Link></h3>
                      {habitsSummary.total ? <span className="panel-note">{habitsSummary.doneNow} of {habitsSummary.total} done</span> : null}
                    </div>
                    {habitRows.map((habit) => (
                      <Link
                        key={habit.id}
                        to="/habits"
                        className="home-row"
                        aria-label={`${habit.title}, ${habit.frequency}, ${habit.doneThisWindow ? "done" : "still to do"}, streak ${habit.streak}`}
                      >
                        <span>{habit.title}</span>
                        <span className="home-week" title="Last 7 days">
                          {habit.week.map((ticked, i) => <i key={i} className={ticked ? "is-on" : ""} />)}
                        </span>
                        <strong className={`state-${habit.streakState}`} title="Streak">{habit.streak}</strong>
                      </Link>
                    ))}
                    {habitsSummary.total ? null : (
                      <p className="panel-note">No habits yet. <Link to="/habits" className="home-link">Start one</Link></p>
                    )}
                  </section>
                </>
              )}
            </article>
          )}

          <FocusCard />

          <article className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Friends</h2>
              <Link to="/friends" className="home-link">All friends</Link>
            </div>
            <FriendStreaks limit={3} compact />
          </article>
        </div>

        <div className="home-more">
          {waiting ? null : (
            <>
              <MonthlyReport uid={user.uid} tasks={tasks} habits={habits} plans={plans} expenses={expenses} />
              <WeeklyReview uid={user.uid} tasks={tasks} habits={habits} plans={plans} expenses={expenses} />
            </>
          )}

          <ExamCountdowns />

          {waiting || blank ? null : (
            <article className="panel">
              <div className="panel-head">
                <h2 className="panel-title">Money this month</h2>
                <Link to="/finance" className="home-link">Open Finance</Link>
              </div>
              {finance.allTimeCount ? (
                <div className="home-money">
                  <p>
                    <strong className={`stat-value ${finance.balance < 0 ? "is-negative" : ""}`}>{formatMoney(Math.abs(finance.balance))}</strong>
                    <span>{finance.balance < 0 ? "more out than in" : "more in than out"}</span>
                    <small>{formatMoney(finance.income)} in, {formatMoney(finance.spend)} out</small>
                  </p>
                  <CashFlowChart data={cashSeries} />
                </div>
              ) : (
                <p className="panel-note">No transactions yet. <Link to="/finance" className="home-link">Add one</Link></p>
              )}
            </article>
          )}
        </div>
      </div>

      {waiting || blank ? null : (
        <article className="panel home-year">
          <div className="panel-head">
            <h2 className="panel-title">Your year</h2>
            <p className="panel-note">
              {activity.total
                ? `${activity.activeDays} active ${activity.activeDays === 1 ? "day" : "days"} and ${activity.total} things logged.`
                : "This fills in as you log habits, plans and money."}
              {habitsSummary.longestStreak ? ` Longest habit streak now: ${habitsSummary.longestStreak}.` : ""}
            </p>
          </div>

          <div className="home-year-scroll" tabIndex={0} role="group" aria-label="Activity by day, last 12 months">
            <div className="home-year-inner" style={{ "--weeks": activityWeeks.length }}>
              <div className="home-year-months" aria-hidden="true">
                {activityWeeks.map((week) => <span key={week.key}>{week.month}</span>)}
              </div>
              <div className="home-year-days">
                {activityCells.map((cell, index) => (
                  <i
                    key={cell?.date || `pad-${index}`}
                    className={cell ? `l${cell.level}` : ""}
                    title={cell ? `${formatDayLabel(cell.date)}: ${cell.count} record${cell.count === 1 ? "" : "s"}` : undefined}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="home-year-foot">
            {dailyQuote}
            <p className="home-year-key" aria-hidden="true">Less <i className="l0" /><i className="l1" /><i className="l2" /><i className="l3" /><i className="l4" /> More</p>
          </div>
        </article>
      )}

      <AchievementWatcher stats={badgeStats} ready={Boolean(user) && !loading} />
    </section>
  );
}

export default Home;
