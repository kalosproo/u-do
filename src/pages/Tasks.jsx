import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FiChevronDown, FiPlus, FiRepeat, FiTrash2, FiX } from "react-icons/fi";
import { useAuth } from "../hooks/useAuth";
import { useAuthGuard } from "../hooks/useAuthGuard";
import { formatRelativeDay, fromDateKey, toDateKey } from "../utils/dateKeys";
import {
  clearTasks,
  createTask,
  deleteTask as deleteTaskDoc,
  fetchTasks,
  setSubtasks,
  setTaskStatus,
} from "../services/tasks";
import { addSubtask, removeSubtask, subtaskProgress, toggleSubtask } from "../utils/subtasks";
import { describeRepeat, EMPTY_REPEAT, WEEKDAYS } from "../utils/recurrence";
import ClearDataButton from "../components/ClearDataButton";
import PageMenu, { PageMenuLabel } from "../components/PageMenu";
import { celebrate } from "../utils/feedback";
import "../styles/tasks.css";

// One list, not a board: a task is either still to do or done. Anything
// once marked "in progress" simply counts as to do.
const FILTERS = [
  ["active", "To do"],
  ["overdue", "Overdue"],
  ["done", "Done"],
  ["all", "All"],
];

const EMPTY = {
  active: ["Nothing to do", "Add something above."],
  overdue: ["Nothing overdue", ""],
  done: ["Nothing done yet", "Tick a task when you finish it."],
  all: ["No tasks yet", "Add one above."],
};

const GROUPS = {
  earlier: "From earlier",
  today: "Today",
  tomorrow: "Tomorrow",
  later: "Later",
  none: "No date",
  done: "Done",
};

const pad = (n) => String(n).padStart(2, "0");
const clockNow = (date = new Date()) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

const completedMs = (task) => {
  const at = task.completedAt;
  if (!at) return 0;
  if (typeof at.toMillis === "function") return at.toMillis();
  const parsed = new Date(at).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
};

const PRIORITIES = ["low", "medium", "high"];

const REPEAT_OPTIONS = [
  ["none", "Once"],
  ["daily", "Every day"],
  ["weekly", "Certain days"],
  ["monthly", "Every month"],
];

/** 14:00 as "2:00 PM", in whatever the reader's locale calls it. */
function formatDueTime(value) {
  if (!/^\d{2}:\d{2}$/.test(value || "")) return "";

  const [hour, minute] = value.split(":").map(Number);
  const at = new Date();
  at.setHours(hour, minute, 0, 0);

  return at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

// One formatter for the whole list: making a new one per row is slow.
const DUE_DATE = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });

function formatDueDate(value) {
  if (!value) return "";

  const parsed = fromDateKey(value);
  if (Number.isNaN(parsed.getTime())) return value;

  return DUE_DATE.format(parsed);
}

/** The check: its edge fills as the steps get done, then the tick closes it. */
const Ring = ({ steps }) => (
  <svg className="tasks-ring" viewBox="0 0 24 24" aria-hidden="true">
    <circle className="tasks-ring-edge" cx="12" cy="12" r="9.5" />
    {steps?.total ? (
      <circle
        className="tasks-ring-part"
        cx="12"
        cy="12"
        r="9.5"
        pathLength="100"
        style={{ strokeDashoffset: 100 - (steps.done / steps.total) * 100 }}
      />
    ) : null}
    <path className="tasks-ring-tick" d="M7.6 12.4l3 3 5.8-6.4" />
  </svg>
);

/** A day's count, kept like on paper: four strokes and a slash. */
const Tally = ({ count }) => (
  <span className="tasks-tally">
    <span className="sr-only">{count} done</span>
    {Array.from({ length: Math.ceil(count / 5) }, (_, index) => {
      const strokes = Math.min(5, count - index * 5);
      const lines = Array.from({ length: Math.min(strokes, 4) }, (__, line) => `M${3 + line * 5} 2v12`);
      return (
        <svg key={index} viewBox="0 0 21 16" aria-hidden="true">
          <path d={`${lines.join("")}${strokes === 5 ? "M0 12 21 4" : ""}`} />
        </svg>
      );
    })}
  </span>
);

function Tasks() {
  const { user } = useAuth();
  const requireUser = useAuthGuard();

  const [tasks, setTasks] = useState([]);
  // The field keeps its own text, so a keystroke doesn't redraw the whole list.
  const titleRef = useRef(null);
  const [hasTitle, setHasTitle] = useState(false);
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [priority, setPriority] = useState("medium");
  const [repeat, setRepeat] = useState(EMPTY_REPEAT);
  // The dashboard links here with ?filter=overdue etc., so the arriving view
  // actually shows the number that was clicked.
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("filter");
  const [filter, setFilter] = useState(
    FILTERS.some(([key]) => key === requested) ? requested : "active"
  );
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  // Just ticked: the row stays where it is until it has folded away.
  const [finishing, setFinishing] = useState(() => new Set());
  const [freshId, setFreshId] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [stepText, setStepText] = useState("");
  // A task due at 18:30 turns overdue at 18:30, not at midnight, so the
  // clock is re-read every minute.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const todayKey = toDateKey(now);
  const tomorrowKey = toDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const nowTime = clockNow(now);

  const loadTasks = useCallback(async () => {
    if (!user) return;

    try {
      setTasks(await fetchTasks(user.uid));
      setLoaded(true);
      setError("");
    } catch (loadError) {
      setError(loadError?.message || "Couldn't load your tasks.");
    }
  }, [user]);

  // Deferred a tick: loading sets state, and React warns about doing that
  // synchronously inside an effect. Every page in the app loads this way.
  useEffect(() => {
    const timer = setTimeout(loadTasks, 0);
    return () => clearTimeout(timer);
  }, [loadTasks]);

  const addTask = async () => {
    const currentUser = requireUser();
    const title = titleRef.current.value.trim();
    if (!currentUser || !title) return;

    try {
      const created = await createTask(currentUser.uid, { title, dueDate, dueTime, priority, repeat });
      if (titleRef.current) titleRef.current.value = "";
      setHasTitle(false);
      setDueDate("");
      setDueTime("");
      setPriority("medium");
      setRepeat(EMPTY_REPEAT);
      setFreshId(created.id);
      setError("");
      loadTasks();
    } catch (addError) {
      setError(addError?.message || "Couldn't add that task.");
    }
  };

  const deleteTask = async (id) => {
    const currentUser = requireUser();
    if (!currentUser) return;

    try {
      await deleteTaskDoc(currentUser.uid, id);
      setError("");
      loadTasks();
    } catch (deleteError) {
      setError(deleteError?.message || "Couldn't delete that task.");
    }
  };

  const markFinishing = (id, on) =>
    setFinishing((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const updateTaskStatus = async (task, nextStatus) => {
    const currentUser = requireUser();
    if (!currentUser || task.status === nextStatus) return;

    if (nextStatus === "done") celebrate();
    markFinishing(task.id, nextStatus === "done");

    // Tick it on screen first so it feels immediate, then persist.
    setTasks((current) =>
      current.map((item) =>
        item.id === task.id
          ? { ...item, status: nextStatus, completed: nextStatus === "done", completedAt: nextStatus === "done" ? new Date() : null }
          : item
      )
    );

    try {
      await setTaskStatus(currentUser.uid, task, nextStatus);
      setError("");
      loadTasks();
    } catch (updateError) {
      setError(updateError?.message || "Couldn't update that task.");
      loadTasks();
    }
  };

  // Steps change on screen first, then save; a failed save reloads the truth.
  const changeSteps = async (task, next) => {
    const currentUser = requireUser();
    if (!currentUser) return;
    setTasks((current) => current.map((item) => (item.id === task.id ? { ...item, subtasks: next } : item)));
    try {
      await setSubtasks(currentUser.uid, task.id, next);
    } catch (stepError) {
      setError(stepError?.message || "Couldn't save that step.");
      loadTasks();
    }
  };

  const isOverdue = useCallback(
    (task) =>
      task.status !== "done" &&
      Boolean(task.dueDate) &&
      (task.dueDate < todayKey || (task.dueDate === todayKey && Boolean(task.dueTime) && task.dueTime < nowTime)),
    [todayKey, nowTime]
  );

  // To do: overdue first, then soonest due, undated last. Done: newest first.
  const visibleTasks = useMemo(() => {
    const open = tasks
      .filter((task) => task.status !== "done" || finishing.has(task.id))
      .sort((a, b) => {
        const late = Number(isOverdue(b)) - Number(isOverdue(a));
        if (late) return late;
        const aKey = a.dueDate ? `${a.dueDate} ${a.dueTime || "99:99"}` : "9999";
        const bKey = b.dueDate ? `${b.dueDate} ${b.dueTime || "99:99"}` : "9999";
        return aKey.localeCompare(bKey);
      });
    const done = tasks
      .filter((task) => task.status === "done" && (filter === "done" || !finishing.has(task.id)))
      .sort((a, b) => completedMs(b) - completedMs(a));

    if (filter === "active") return open;
    if (filter === "overdue") return open.filter((task) => isOverdue(task) || finishing.has(task.id));
    if (filter === "done") return done;
    return [...open, ...done];
  }, [filter, finishing, isOverdue, tasks]);

  const stats = useMemo(() => {
    const done = tasks.filter((task) => task.status === "done").length;

    return {
      done,
      active: tasks.length - done,
      overdue: tasks.filter(isOverdue).length,
    };
  }, [isOverdue, tasks]);

  const dayName = (key) => {
    const near = formatRelativeDay(key, now);
    return /day$|^Tomorrow$/.test(near) ? near : formatDueDate(key);
  };

  const groupOf = (task) => {
    if (task.status === "done" && !(finishing.has(task.id) && filter !== "done")) {
      if (filter !== "done") return "done";
      return completedMs(task) ? toDateKey(new Date(completedMs(task))) : "undated";
    }
    if (!task.dueDate) return "none";
    if (task.dueDate < todayKey) return "earlier";
    if (task.dueDate === todayKey) return "today";
    return task.dueDate === tomorrowKey ? "tomorrow" : "later";
  };

  // The list is already in order, so a group is simply a run of rows.
  const groups = [];
  for (const task of visibleTasks) {
    const key = groupOf(task);
    if (groups.at(-1)?.key !== key) groups.push({ key, tasks: [] });
    groups.at(-1).tasks.push(task);
  }

  const groupTitle = (key) => GROUPS[key] || (key === "undated" ? "Earlier" : dayName(key));

  /** Only what the group heading doesn't already say. */
  const whenText = (task, group) => {
    const time = formatDueTime(task.dueTime);
    if (group === "done") return completedMs(task) ? dayName(toDateKey(new Date(completedMs(task)))) : "";
    if (filter === "done") {
      return completedMs(task)
        ? new Date(completedMs(task)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
        : "";
    }
    if (group === "earlier" || group === "later") return [dayName(task.dueDate), time].filter(Boolean).join(", ");
    return isOverdue(task) ? `Overdue since ${time}` : time;
  };

  const showFilter = (key) => {
    setFilter(key);
    setFinishing(new Set());
    // Keep the address honest about what is on screen.
    if (key === "active") searchParams.delete("filter");
    else searchParams.set("filter", key);
    setSearchParams(searchParams, { replace: true });
  };

  const unread = Boolean(user) && !loaded;
  const drafting = Boolean(hasTitle || dueDate || dueTime || priority !== "medium" || repeat.kind !== "none");
  const draftGroup = groupOf({ dueDate });

  const renderTask = (task, group) => {
    const overdue = isOverdue(task);
    const done = task.status === "done";
    const leaving = done && finishing.has(task.id) && filter !== "done";
    const steps = subtaskProgress(task.subtasks);
    const open = openId === task.id;
    const when = whenText(task, group);
    const repeatLabel = describeRepeat(task.repeat);
    const metaId = `task-meta-${task.id}`;

    return (
      <li
        key={task.id}
        className={`tasks-item is-${task.priority} ${done ? "is-done" : ""} ${leaving ? "is-leaving" : ""} ${open ? "is-open" : ""} ${freshId === task.id ? "is-fresh" : ""}`}
        onAnimationEnd={(event) => {
          if (event.animationName === "tasks-fold") markFinishing(task.id, false);
        }}
      >
        <div>
          <div className="tasks-row">
            <button
              type="button"
              className="tasks-check"
              aria-label={done ? `Mark ${task.title} as not done` : `Mark ${task.title} done`}
              title={task.priority === "high" ? "High priority" : undefined}
              onClick={() => updateTaskStatus(task, done ? "todo" : "done")}
            >
              <Ring steps={done ? null : steps} />
            </button>

            <button
              type="button"
              className="tasks-body"
              data-tip="steps"
              aria-expanded={open}
              aria-label={`${task.title}, ${open ? "hide" : "show"} steps`}
              aria-describedby={metaId}
              onClick={() => {
                setOpenId(open ? null : task.id);
                setStepText("");
              }}
            >
              <span className="tasks-text">
                <span className="tasks-title">
                  <span className={leaving ? "is-struck" : ""}>{task.title}</span>
                </span>
                <span className="tasks-meta" id={metaId}>
                  {when ? <span className={overdue ? "is-late" : ""}>{when}</span> : null}
                  {repeatLabel ? <span><FiRepeat aria-hidden="true" />{repeatLabel}</span> : null}
                  {steps.total ? <span>{steps.done} of {steps.total} steps</span> : null}
                </span>
              </span>
              <FiChevronDown className="tasks-expand" aria-hidden="true" />
            </button>

            <button
              type="button"
              className="tasks-delete"
              aria-label={`Delete ${task.title}`}
              title="Delete"
              onClick={() => deleteTask(task.id)}
            >
              <FiTrash2 />
            </button>
          </div>

          {open ? (
            <div className="tasks-steps">
              <div>
                {task.subtasks?.length ? (
                  <ul>
                    {task.subtasks.map((step) => (
                      <li key={step.id}>
                        <label>
                          <input
                            type="checkbox"
                            checked={step.done}
                            onChange={() => changeSteps(task, toggleSubtask(task.subtasks, step.id))}
                          />
                          <span>
                            <span className={step.done ? "is-struck" : ""}>{step.title}</span>
                          </span>
                        </label>
                        <button
                          type="button"
                          className="tasks-step-remove"
                          aria-label={`Remove step ${step.title}`}
                          onClick={() => changeSteps(task, removeSubtask(task.subtasks, step.id))}
                        >
                          <FiX />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!stepText.trim()) return;
                    changeSteps(task, addSubtask(task.subtasks, stepText));
                    setStepText("");
                  }}
                >
                  <input
                    value={stepText}
                    maxLength={120}
                    placeholder={task.subtasks?.length ? "Add another step" : "Break it into steps: add the first one"}
                    onChange={(event) => setStepText(event.target.value)}
                    aria-label={`New step for ${task.title}`}
                  />
                  <button type="submit" className="btn btn-sm" disabled={!stepText.trim() || (task.subtasks?.length || 0) >= 30}>
                    Add
                  </button>
                </form>
              </div>
            </div>
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <section className="page tasks-page settle">
      <header className="page-head tasks-head">
        <div>
          <h1 className="page-title">Tasks</h1>
          <p className="page-sub">
            {unread ? (error ? "Your list didn't open" : "Opening your list") : `${stats.active} to do · ${stats.done} done`}
            {stats.overdue ? ` · ${stats.overdue} overdue` : ""}
          </p>
        </div>

        <div className="toolbar tasks-filters" role="group" aria-label="Show">
          {FILTERS.filter(([key]) => key !== "overdue" || stats.overdue || filter === "overdue").map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`chip ${filter === key ? "active" : ""}`}
              aria-pressed={filter === key}
              onClick={() => showFilter(key)}
            >
              {label}
              {key === "overdue" && stats.overdue ? ` ${stats.overdue}` : ""}
            </button>
          ))}
        </div>

        <PageMenu label="Task actions">
          <PageMenuLabel>Danger zone</PageMenuLabel>
          <ClearDataButton
            label="Clear tasks"
            noun="tasks"
            count={tasks.length}
            clear={clearTasks}
            onCleared={loadTasks}
          />
        </PageMenu>
      </header>

      {error ? (
        <p className="page-error tasks-error" role="alert">
          {error}
          {unread ? <button type="button" className="btn btn-sm" onClick={loadTasks}>Try again</button> : null}
        </p>
      ) : null}

      <section className="panel tasks-sheet" aria-label="Tasks">
        {/* The line you write on is the row it becomes: its margin says which
            day it will go under, its ring how much it weighs. */}
        <div className={`tasks-draft is-${priority} ${drafting ? "is-drafting" : ""}`}>
          <span className="tasks-margin" aria-hidden="true">{drafting ? groupTitle(draftGroup) : "New"}</span>

          <div className="tasks-line">
            <Ring />
            <input
              placeholder="What needs doing?"
              aria-label="What needs doing?"
              ref={titleRef}
              onChange={(e) => setHasTitle(Boolean(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Enter") addTask();
              }}
            />
            <button type="button" className="btn btn-primary" onClick={addTask} inert={!drafting}>
              <FiPlus aria-hidden="true" /> Add
            </button>
          </div>

          <div className="tasks-choices" inert={!drafting}>
            <div>
              <div className="tasks-choice-row">
                {[
                  ["Today", todayKey],
                  ["Tomorrow", tomorrowKey],
                ].map(([label, key]) => (
                  <button
                    key={key}
                    type="button"
                    className={`chip ${dueDate === key ? "active" : ""}`}
                    aria-pressed={dueDate === key}
                    onClick={() => setDueDate(dueDate === key ? "" : key)}
                  >
                    {label}
                  </button>
                ))}
                <div className="time-input">
                  <input
                    type="date"
                    className={dueDate ? "" : "is-empty"}
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    aria-label="Due date"
                  />
                  {dueDate ? null : <span className="time-input-hint" aria-hidden="true">Pick a day</span>}
                </div>
                <div className="time-input">
                  <input
                    type="time"
                    className={dueTime ? "" : "is-empty"}
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    aria-label="Due time (optional)"
                    title="Optional. A task with a time stays quiet until then, and is reminded 30 minutes before."
                  />
                  {dueTime ? null : <span className="time-input-hint" aria-hidden="true">Any time</span>}
                </div>
                <select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
                  {PRIORITIES.map((item) => (
                    <option key={item} value={item}>
                      {item[0].toUpperCase() + item.slice(1)} priority
                    </option>
                  ))}
                </select>
                <select
                  value={repeat.kind}
                  onChange={(e) => setRepeat({ kind: e.target.value, days: repeat.days })}
                  aria-label="Repeat"
                >
                  {REPEAT_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Only asked for when it is the answer to something. A day picker
                  sitting there permanently would imply every task repeats. */}
              {repeat.kind === "weekly" ? (
                <div className="tasks-days" role="group" aria-label="Repeat on">
                  {WEEKDAYS.map((day) => {
                    const picked = repeat.days.includes(day.value);

                    return (
                      <button
                        key={day.value}
                        type="button"
                        className={`chip ${picked ? "active" : ""}`}
                        aria-pressed={picked}
                        aria-label={day.label}
                        title={day.label}
                        onClick={() =>
                          setRepeat((current) => ({
                            kind: "weekly",
                            days: picked
                              ? current.days.filter((value) => value !== day.value)
                              : [...current.days, day.value].sort((a, b) => a - b),
                          }))
                        }
                      >
                        {day.short}
                      </button>
                    );
                  })}

                  {repeat.days.length === 0 ? (
                    <span className="panel-note">Pick at least one, or it never comes back.</span>
                  ) : null}
                </div>
              ) : null}

              {repeat.kind !== "none" && !dueDate ? (
                <p className="panel-note">Give it a first day too, so it knows when to come back.</p>
              ) : null}
            </div>
          </div>
        </div>

        {groups.length ? (
          <div className="tasks-groups" key={filter}>
            {groups.map((group) => (
              <section
                key={group.key}
                className={`tasks-group ${group.tasks.every((task) => finishing.has(task.id)) ? "is-leaving" : ""}`}
              >
                <div>
                  <h2 className="tasks-margin">
                    {groupTitle(group.key)}
                    {group.key === "today" ? <small>{formatDueDate(todayKey)}</small> : null}
                    {group.key === "tomorrow" ? <small>{formatDueDate(tomorrowKey)}</small> : null}
                    {filter === "done" ? <Tally count={group.tasks.length} /> : null}
                  </h2>
                  <ul>{group.tasks.map((task) => renderTask(task, group.key))}</ul>
                </div>
              </section>
            ))}
          </div>
        ) : null}

        {unread && !error ? (
          <div className="tasks-loading" role="status">
            <span className="sr-only">Loading your tasks</span>
            <i /><i /><i />
          </div>
        ) : null}

        {!groups.length && !unread ? (
          <div className="tasks-empty">
            <h2>{EMPTY[filter][0]}</h2>
            {filter === "active" && stats.done ? (
              <button type="button" className="btn" onClick={() => showFilter("done")}>See what you&apos;ve done</button>
            ) : (
              <p>{EMPTY[filter][1]}</p>
            )}
          </div>
        ) : null}
      </section>
    </section>
  );
}

export default Tasks;
