import { FiBookOpen, FiChevronLeft, FiChevronRight, FiClock, FiCpu, FiPlus, FiTrash2, FiX } from "react-icons/fi";
import { Fragment, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { generateWeeklyPlan } from "../services/autoPlanner";
import { useAuth } from "../hooks/useAuth";
import { useAuthGuard } from "../hooks/useAuthGuard";
import { toDateKey } from "../utils/dateKeys";
import { fetchPendingTaskSummaries } from "../services/tasks";
import {
  createPlan,
  deletePlan as deletePlanDoc,
  fetchPlans,
  persistPlanOrder,
  renamePlan,
  setPlanCompleted,
} from "../services/planner";
import { celebrate } from "../utils/feedback";
import PlannerSheet from "../components/PlannerSheet";
import RevisionPlanner from "../components/RevisionPlanner";
import TimetableManager from "../components/TimetableManager";
import { listClasses } from "../services/timetable";
import { classesOn } from "../utils/timetable";
import "../styles/planner.css";

// Seven columns need about 980px; anything narrower gets the week as an agenda.
const AGENDA = "(max-width: 1279px)";
const subscribeAgenda = (onChange) => {
  const query = window.matchMedia(AGENDA);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const isAgenda = () => window.matchMedia(AGENDA).matches;

const formatDate = (date, options) => date.toLocaleDateString("en-IN", options);

const weekTitle = (offset) => {
  if (offset === 0) return "This week";
  if (offset === 1) return "Next week";
  if (offset === -1) return "Last week";
  return offset > 0 ? `In ${offset} weeks` : `${-offset} weeks ago`;
};

function sortPlans(list) {
  return [...list].sort((a, b) => {
    if (Boolean(a.completed) !== Boolean(b.completed)) {
      return a.completed ? 1 : -1;
    }

    const orderA = Number.isFinite(a.order) ? a.order : 9999;
    const orderB = Number.isFinite(b.order) ? b.order : 9999;
    if (orderA !== orderB) return orderA - orderB;

    return (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0);
  });
}

function PlanRow({
  plan,
  isFinishing,
  isDragging,
  editingTaskId,
  editingText,
  setEditingText,
  setEditingTaskId,
  updateTask,
  deletePlan,
  toggleCompleted,
  onDragStart,
  onDragEnd,
  onDropOnTask,
}) {
  const done = Boolean(plan.completed) || isFinishing;
  const editing = editingTaskId === plan.id;

  return (
    <li
      className={`planner-item ${done ? "is-done" : ""} ${isFinishing ? "is-fresh" : ""} ${isDragging ? "is-dragging" : ""}`}
      draggable={!done && !editing}
      onDragStart={() => onDragStart(plan.id)}
      onDragEnd={onDragEnd}
      onDrop={(e) => {
        // The day underneath also takes drops, and would move it again to the end.
        e.stopPropagation();
        onDropOnTask(plan.id);
      }}
    >
      <label className="planner-check">
        <input type="checkbox" checked={done} aria-label={plan.title} onChange={() => toggleCompleted(plan)} />
      </label>

      {editing ? (
        <input
          autoFocus
          className="planner-input"
          aria-label="Task title"
          value={editingText}
          onChange={(e) => setEditingText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") updateTask(plan.id);
            if (e.key === "Escape") {
              setEditingTaskId(null);
              setEditingText("");
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="planner-item-title"
          onClick={() => {
            setEditingTaskId(plan.id);
            setEditingText(plan.title);
          }}
        >
          <span className={done ? "is-struck" : ""}>{plan.title}</span>
          {plan.time ? <small>{plan.time}</small> : null}
        </button>
      )}

      <button type="button" className="planner-delete" aria-label={`Delete ${plan.title}`} onClick={() => deletePlan(plan.id)}>
        <FiTrash2 aria-hidden="true" />
      </button>
    </li>
  );
}

function Planner() {
  const [plans, setPlans] = useState([]);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [activeInputDate, setActiveInputDate] = useState(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [editingText, setEditingText] = useState("");
  const [dragTaskId, setDragTaskId] = useState(null);
  const [overDate, setOverDate] = useState(null);
  const [finishingIds, setFinishingIds] = useState([]);
  const [pickedDate, setPickedDate] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const agenda = useSyncExternalStore(subscribeAgenda, isAgenda);
  const [autoPlanOpen, setAutoPlanOpen] = useState(false);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [timetableOpen, setTimetableOpen] = useState(false);
  const [classState, setClassState] = useState({ uid: null, list: [] });
  const [autoPlanLoading, setAutoPlanLoading] = useState(false);
  const [autoPlanApplying, setAutoPlanApplying] = useState(false);
  const [autoPlanSummary, setAutoPlanSummary] = useState("");
  const [autoPlanItems, setAutoPlanItems] = useState([]);
  const [autoPlanStatus, setAutoPlanStatus] = useState("");

  const { user } = useAuth();
  const requireUser = useAuthGuard();
  const formatDateKey = toDateKey;

  const loadPlans = useCallback(async () => {
    if (!user) return;

    try {
      setPlans(await fetchPlans(user.uid));
    } catch (loadError) {
      setAutoPlanStatus(loadError?.message || "Couldn't load your planner.");
    }
    setLoaded(true);
  }, [user]);

  const addTaskToDate = async (date) => {
    const currentUser = requireUser();
    if (!currentUser || !newTaskTitle.trim()) return;

    const dateKey = formatDateKey(date);
    const dayPlans = plans.filter((plan) => plan.date === dateKey && !plan.completed);

    try {
      await createPlan(currentUser.uid, {
        title: newTaskTitle.trim(),
        date: dateKey,
        order: dayPlans.length,
      });
    } catch (error) {
      // LimitNotice has already said why; what they typed stays put.
      if (error.code === "plan/limit") return;
      throw error;
    }

    setNewTaskTitle("");
    setActiveInputDate(null);
    loadPlans();
  };

  const updateTask = async (planId) => {
    const currentUser = requireUser();
    if (!currentUser || !editingText.trim()) return;

    await renamePlan(currentUser.uid, planId, editingText.trim());

    setEditingTaskId(null);
    setEditingText("");
    loadPlans();
  };

  const toggleCompleted = async (plan) => {
    const currentUser = requireUser();
    if (!currentUser || finishingIds.includes(plan.id)) return;

    const finishing = !plan.completed;
    if (finishing) {
      celebrate();
      setFinishingIds((ids) => [...ids, plan.id]);
    }

    const sameDay = plans.filter((item) => item.date === plan.date && item.id !== plan.id);
    const targetGroup = sameDay.filter((item) => item.completed === !plan.completed);

    try {
      // The strike plays out in place before the row joins the finished ones.
      await Promise.all([
        setPlanCompleted(currentUser.uid, plan.id, !plan.completed, targetGroup.length),
        finishing ? new Promise((resolve) => setTimeout(resolve, 600)) : null,
      ]);
      await loadPlans();
    } finally {
      setFinishingIds((ids) => ids.filter((id) => id !== plan.id));
    }
  };

  const deletePlan = async (planId) => {
    const currentUser = requireUser();
    if (!currentUser) return;
    await deletePlanDoc(currentUser.uid, planId);
    loadPlans();
  };

  // Deferred a tick: loading sets state, and React warns about doing that
  // synchronously inside an effect. Every page in the app loads this way.
  useEffect(() => {
    const timer = setTimeout(loadPlans, 0);
    return () => clearTimeout(timer);
  }, [loadPlans]);

  const getStartOfWeek = (date) => {
    const d = new Date(date);
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return d;
  };

  const startOfWeek = getStartOfWeek(currentDate);

  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }).map((_, i) => {
        const date = new Date(startOfWeek);
        date.setDate(startOfWeek.getDate() + i);
        return date;
      }),
    [startOfWeek]
  );

  const plansByDate = useMemo(
    () =>
      plans.reduce((acc, plan) => {
        if (!acc[plan.date]) {
          acc[plan.date] = [];
        }
        acc[plan.date].push(plan);
        return acc;
      }, {}),
    [plans]
  );

  const sortedPlansByDate = useMemo(() => {
    const sorted = {};
    Object.keys(plansByDate).forEach((dateKey) => {
      sorted[dateKey] = sortPlans(plansByDate[dateKey]);
    });
    return sorted;
  }, [plansByDate]);

  const totalWeekTasks = weekDays.reduce((acc, day) => {
    const dayKey = formatDateKey(day);
    return acc + (sortedPlansByDate[dayKey]?.length || 0);
  }, 0);

  const completedWeekTasks = weekDays.reduce((acc, day) => {
    const dayKey = formatDateKey(day);
    const completed = (sortedPlansByDate[dayKey] || []).filter((plan) => plan.completed).length;
    return acc + completed;
  }, 0);

  const findPlanById = (id) => plans.find((item) => item.id === id);

  const moveAndPersistOrder = async (dayKey, nextDayPlans) => {
    const currentUser = requireUser();
    if (!currentUser) return;
    await persistPlanOrder(currentUser.uid, dayKey, nextDayPlans);
  };

  const moveTask = async (targetDate, targetTaskId = null) => {
    const currentUser = requireUser();
    if (!dragTaskId || !currentUser) return;

    const activePlan = findPlanById(dragTaskId);
    if (!activePlan || activePlan.completed) return;

    const fromDate = activePlan.date;
    const fromPlans = sortPlans((plansByDate[fromDate] || []).filter((p) => !p.completed));
    const toPlans = sortPlans((plansByDate[targetDate] || []).filter((p) => !p.completed));

    if (fromDate === targetDate) {
      const oldIndex = fromPlans.findIndex((p) => p.id === dragTaskId);
      const overIndex = targetTaskId ? toPlans.findIndex((p) => p.id === targetTaskId) : toPlans.length - 1;
      if (oldIndex < 0 || overIndex < 0 || oldIndex === overIndex) {
        setDragTaskId(null);
        return;
      }

      const reordered = [...fromPlans];
      const [moved] = reordered.splice(oldIndex, 1);
      reordered.splice(overIndex, 0, moved);

      await moveAndPersistOrder(fromDate, reordered);
      setDragTaskId(null);
      loadPlans();
      return;
    }

    const sourceWithoutActive = fromPlans.filter((p) => p.id !== dragTaskId);
    const moving = { ...activePlan, date: targetDate };
    const targetIndex = targetTaskId ? Math.max(toPlans.findIndex((p) => p.id === targetTaskId), 0) : toPlans.length;

    const targetNext = [...toPlans];
    targetNext.splice(targetIndex, 0, moving);

    await Promise.all([
      moveAndPersistOrder(fromDate, sourceWithoutActive),
      moveAndPersistOrder(targetDate, targetNext),
    ]);

    setDragTaskId(null);
    loadPlans();
  };

  const openAutoPlanner = async () => {
    const currentUser = requireUser();
    if (!currentUser) return;
    setAutoPlanOpen(true); setAutoPlanLoading(true); setAutoPlanStatus(""); setAutoPlanSummary(""); setAutoPlanItems([]);
    const weekDates = weekDays.map((date) => ({ date: formatDateKey(date), weekday: date.toLocaleDateString("en-US", { weekday: "short" }) }));
    const scheduledByDate = Object.fromEntries(weekDates.map(({ date }) => [date, (sortedPlansByDate[date] || []).map((plan) => plan.title)]));
    try {
      const pendingTasks = await fetchPendingTaskSummaries(currentUser.uid);
      const result = await generateWeeklyPlan({ weekDates, pendingTasks, scheduledByDate });
      setAutoPlanSummary(result.summary); setAutoPlanItems(result.assignments.map((item, index) => ({ ...item, id: `${item.date}-${index}` }))); setAutoPlanStatus(result.error || "");
    } catch (error) { setAutoPlanStatus(error?.message || "Couldn't load your tasks. Please try again."); }
    finally { setAutoPlanLoading(false); }
  };
  const closeAutoPlanner = () => { setAutoPlanOpen(false); setAutoPlanItems([]); setAutoPlanSummary(""); setAutoPlanStatus(""); };
  const startAddingTask = (dateKey) => {
    if (!requireUser()) return;
    setActiveInputDate(dateKey);
    setNewTaskTitle("");
  };
  const applyAutoPlan = async () => {
    const currentUser = requireUser();
    if (!currentUser || !autoPlanItems.length) return;
    setAutoPlanApplying(true); setAutoPlanStatus("");
    try {
      const countByDate = {};
      autoPlanItems.forEach(({ date }) => { countByDate[date] ??= (sortedPlansByDate[date] || []).length; });
      await Promise.all(autoPlanItems.map(({ title, date, priority }) => createPlan(currentUser.uid, { title, date, priority, order: countByDate[date]++ })));
      await loadPlans(); closeAutoPlanner();
    } catch (error) { setAutoPlanStatus(error?.message || "Couldn't add these to your planner. Please try again."); }
    finally { setAutoPlanApplying(false); }
  };

  // The timetable, shown in each day's column. Read once per account.
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    listClasses(user.uid)
      .then((list) => !cancelled && setClassState({ uid: user.uid, list }))
      .catch(() => !cancelled && setClassState({ uid: user.uid, list: [] }));
    return () => {
      cancelled = true;
    };
  }, [user]);
  const classes = user && classState.uid === user.uid ? classState.list : [];

  const now = new Date();
  const todayKey = formatDateKey(now);
  const weekOffset = Math.round((startOfWeek - getStartOfWeek(now)) / 604800000);
  const loading = Boolean(user) && (!loaded || classState.uid !== user.uid);
  const sunday = weekDays[6];
  const weekRange = `${formatDate(startOfWeek, { day: "numeric", month: startOfWeek.getMonth() === sunday.getMonth() ? undefined : "long" })} to ${formatDate(sunday, { day: "numeric", month: "long" })}`;

  const days = weekDays.map((date) => {
    const dateKey = formatDateKey(date);
    const dayPlans = sortedPlansByDate[dateKey] || [];
    const dayClasses = classesOn(classes, date.getDay());
    const isToday = dateKey === todayKey;
    const isPast = dateKey < todayKey;
    return {
      date,
      dateKey,
      dayPlans,
      dayClasses,
      isToday,
      isPast,
      isQuiet: !loading && !isToday && !dayPlans.length && !dayClasses.length && activeInputDate !== dateKey,
      // How much of the day is behind us: what the week's line is filled to.
      gone: isPast ? 1 : isToday ? (now.getHours() * 60 + now.getMinutes()) / 1440 : 0,
    };
  });
  const todayIndex = days.findIndex((day) => day.isToday);
  const shownDays = agenda && todayIndex > 0 ? [...days.slice(todayIndex), ...days.slice(0, todayIndex)] : days;
  const columns = days.map((day) => `minmax(0, ${day.isToday ? 2.2 : day.isQuiet ? 0.7 : 1.25}fr)`).join(" ");
  const emptyWeek = !loading && days.every((day) => !day.dayPlans.length && !day.dayClasses.length);

  const changeWeek = (step) =>
    setCurrentDate((prev) => {
      const newDate = new Date(prev);
      newDate.setDate(newDate.getDate() + step * 7);
      return newDate;
    });

  const jumpTo = (dateKey) => {
    setPickedDate(dateKey);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`day-${dateKey}`)?.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
  };

  const endDrag = () => {
    setDragTaskId(null);
    setOverDate(null);
  };

  return (
    <>
      <section className="page settle planner">
        <header className="page-head">
          <div>
            <div className="planner-title">
              <h1 className="page-title">{weekTitle(weekOffset)}</h1>
              <div className="planner-nav" role="navigation" aria-label="Week navigation">
                <button type="button" aria-label="Previous week" onClick={() => changeWeek(-1)}>
                  <FiChevronLeft aria-hidden="true" />
                </button>
                <button type="button" aria-label="Next week" onClick={() => changeWeek(1)}>
                  <FiChevronRight aria-hidden="true" />
                </button>
              </div>
            </div>
            <p className="page-sub planner-sub">
              {weekRange}
              {totalWeekTasks ? <span>{completedWeekTasks} of {totalWeekTasks} done</span> : null}
              {weekOffset ? (
                <button type="button" className="planner-back" onClick={() => setCurrentDate(new Date())}>
                  Back to this week
                </button>
              ) : null}
            </p>
          </div>

          <div className="planner-tools" role="group" aria-label="Planning tools">
            <button type="button" onClick={openAutoPlanner}>
              <FiCpu aria-hidden="true" /> Auto-plan
            </button>
            <button type="button" data-tip="revision" onClick={() => { if (requireUser()) setRevisionOpen(true); }}>
              <FiBookOpen aria-hidden="true" /> Revision
            </button>
            <button type="button" onClick={() => { if (requireUser()) setTimetableOpen(true); }}>
              <FiClock aria-hidden="true" /> Timetable
            </button>
          </div>
        </header>

        {autoPlanStatus && !autoPlanOpen ? <p className="page-error" role="alert">{autoPlanStatus}</p> : null}

        <div className={`panel planner-week ${agenda ? "is-agenda" : ""}`} style={{ "--columns": columns }} aria-busy={loading}>
          {agenda ? (
            <div className="planner-chips" role="navigation" aria-label="Jump to a day">
              {days.map((day) => (
                <button
                  key={day.dateKey}
                  type="button"
                  className={day.dayPlans.length || day.dayClasses.length ? "has-plans" : ""}
                  aria-label={formatDate(day.date, { weekday: "long", day: "numeric", month: "long" })}
                  aria-current={day.isToday ? "date" : undefined}
                  onClick={() => jumpTo(day.dateKey)}
                >
                  <span>{formatDate(day.date, { weekday: "short" })}</span>
                  {day.date.getDate()}
                </button>
              ))}
            </div>
          ) : null}

          {shownDays.map(({ date, dateKey, dayPlans, dayClasses, isToday, isPast, isQuiet, gone }, index) => (
            <Fragment key={dateKey}>
              {agenda && todayIndex > 0 && index === days.length - todayIndex ? <p className="planner-earlier">Earlier this week</p> : null}
              <div
                id={`day-${dateKey}`}
                className={`planner-day ${isToday ? "is-today" : ""} ${isPast ? "is-past" : ""} ${isQuiet ? "is-quiet" : ""} ${
                  overDate === dateKey ? "is-over" : ""
                } ${pickedDate === dateKey ? "is-picked" : ""}`}
                style={{ "--gone": gone, "--n": index }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragTaskId) setOverDate(dateKey);
                }}
                onDrop={() => moveTask(dateKey)}
              >
                <h2 className="planner-day-head">
                  <span className="planner-day-name">
                    {isToday ? <>Today <small>{formatDate(date, { weekday: "long" })}</small></> : formatDate(date, { weekday: "short" })}
                  </span>
                  <span className="planner-day-num">{date.getDate()}</span>
                </h2>

                <div className="planner-line" aria-hidden="true" />

                <div className="planner-day-body">
                  {loading ? (
                    <div className="planner-ghost" />
                  ) : (
                    <ul className="planner-list">
                      {dayClasses.map((cls) => (
                        <li key={cls.id} className="planner-class">
                          <strong>{cls.subject}</strong>
                          <span>{cls.start}–{cls.end}</span>
                          {cls.room ? <span>{cls.room}</span> : null}
                        </li>
                      ))}
                      {dayPlans.map((plan) => (
                        <PlanRow
                          key={plan.id}
                          plan={plan}
                          isFinishing={finishingIds.includes(plan.id)}
                          isDragging={dragTaskId === plan.id}
                          editingTaskId={editingTaskId}
                          editingText={editingText}
                          setEditingText={setEditingText}
                          setEditingTaskId={setEditingTaskId}
                          updateTask={updateTask}
                          deletePlan={deletePlan}
                          toggleCompleted={toggleCompleted}
                          onDragStart={setDragTaskId}
                          onDragEnd={endDrag}
                          onDropOnTask={(targetTaskId) => moveTask(dateKey, targetTaskId)}
                        />
                      ))}
                    </ul>
                  )}

                  {isToday && !loading && !emptyWeek && !dayPlans.length && !dayClasses.length ? (
                    <p className="planner-hint">Nothing planned for today.</p>
                  ) : null}

                  {activeInputDate === dateKey ? (
                    <form
                      className="planner-add-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        addTaskToDate(date);
                      }}
                    >
                      <input
                        autoFocus
                        className="planner-input"
                        placeholder="New task"
                        aria-label={`New task for ${formatDate(date, { weekday: "long" })}`}
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setActiveInputDate(null);
                            setNewTaskTitle("");
                          }
                        }}
                      />
                      <button type="submit" className="btn btn-primary btn-sm">Save</button>
                      <button type="button" className="btn btn-sm" onClick={() => setActiveInputDate(null)}>Cancel</button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="planner-add"
                      aria-label={`Add task on ${formatDate(date, { weekday: "long" })}`}
                      onClick={() => startAddingTask(dateKey)}
                    >
                      <FiPlus aria-hidden="true" /> <span>Add task</span>
                    </button>
                  )}
                </div>
              </div>
            </Fragment>
          ))}

          {emptyWeek ? (
            <p className="planner-empty">
              Nothing planned yet. Add a task to any day, or let Auto-plan spread your open tasks across the week.
            </p>
          ) : null}
        </div>
      </section>

      {autoPlanOpen ? (
        <PlannerSheet
          title="Auto-plan your week"
          onClose={closeAutoPlanner}
          actions={
            !autoPlanLoading && autoPlanItems.length ? (
              <>
                <button type="button" className="btn" onClick={closeAutoPlanner} disabled={autoPlanApplying}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={applyAutoPlan} disabled={autoPlanApplying}>
                  {autoPlanApplying ? "Adding…" : `Add ${autoPlanItems.length} to planner`}
                </button>
              </>
            ) : null
          }
        >
          {autoPlanLoading ? (
            <div className="autoplan-wait" role="status">
              <p>Reading your tasks and the week so far</p>
              <span aria-hidden="true" />
            </div>
          ) : (
            <>
              {autoPlanSummary ? <p>{autoPlanSummary}</p> : null}
              {autoPlanStatus ? <p className="autoplan-status" role="alert">{autoPlanStatus}</p> : null}
              {autoPlanItems.length ? (
                <ul className="autoplan-rows">
                  {autoPlanItems.map((item) => (
                    <li key={item.id}>
                      <span>{formatDate(new Date(`${item.date}T00:00:00`), { weekday: "short", day: "numeric", month: "short" })}</span>
                      <strong>
                        {item.title}
                        <small>{item.priority} priority</small>
                      </strong>
                      <button
                        type="button"
                        className="planner-delete"
                        onClick={() => setAutoPlanItems((items) => items.filter((current) => current.id !== item.id))}
                        aria-label={`Remove ${item.title}`}
                      >
                        <FiX aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : !autoPlanStatus && !autoPlanSummary ? (
                <p className="autoplan-muted">Nothing new to schedule right now.</p>
              ) : null}
            </>
          )}
        </PlannerSheet>
      ) : null}
      {timetableOpen ? (
        <TimetableManager
          classes={classes}
          onChange={(list) => setClassState({ uid: user?.uid, list })}
          onClose={() => setTimetableOpen(false)}
        />
      ) : null}
      {revisionOpen ? <RevisionPlanner onClose={() => setRevisionOpen(false)} onAdded={() => loadPlans()} /> : null}
    </>
  );
}

export default Planner;
