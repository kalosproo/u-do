import { composeMessages, DEFAULT_LEAD, minutesOf, RUN_MINUTES } from "../../functions/src/notifications/cadence.js";
import { composeExamNudge } from "../../functions/src/notifications/examNudge.js";
import { toDateKey } from "./dateKeys.js";

/**
 * The Android app's reminders, worked out ahead of time so the phone can ring
 * them itself: on the minute, with no internet and no server.
 *
 * The wording and rhythm are the server's own (functions/src/notifications).
 * Two things differ. A task with a time rings at exactly that time rather than
 * at the next half hour. And the repeats run only for the day the app was last
 * opened: after that the phone can't know what was ticked on another device,
 * so it keeps to the day's opening round and the timed ones.
 */
const DAYS = 7;

const isOpen = (task) => task.status !== "done" && task.completed !== true;

const workOn = ({ tasks, habits, plans }, dayKey) => ({
  tasks: tasks.filter((task) => isOpen(task) && task.dueDate && task.dueDate <= dayKey),
  habits: habits.filter((habit) => (habit.logs || habit.completedDays || {})[dayKey] !== true),
  plans: plans.filter((plan) => plan.date === dayKey && plan.completed !== true),
  dayKey,
});

const only = (tasks, dayKey) => ({ tasks, habits: [], plans: [], dayKey });

/** Everything to ring in the coming week, soonest first: { at, tag, title, body, url }. */
export const planReminders = ({ tasks = [], habits = [], plans = [], exams = [], focusDays = [] }, { start, end, types = {} }, now = new Date()) => {
  const opens = minutesOf(start, 8 * 60);
  const length = (minutesOf(end, 21 * 60) - opens + 1440) % 1440;
  const queue = [];

  // From yesterday, whose window may run past midnight into today.
  for (let day = -1; day < DAYS; day += 1) {
    for (let offset = 0; offset <= length; offset += 1) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, 0, opens + offset);
      if (at <= now) continue;

      const dayKey = toDateKey(at);
      const minute = (opens + offset) % 1440;
      const add = (messages) => messages.forEach((message) => queue.push({ at: at.getTime(), ...message }));

      const timed = types.tasks === false ? [] : tasks.filter((task) => isOpen(task) && task.dueDate === dayKey && task.dueTime);
      const dueIn = (task) => minutesOf(task.dueTime, 0) - minute;
      const leadOf = (task) => (Number.isFinite(task.leadMinutes) ? task.leadMinutes : DEFAULT_LEAD);

      // 1 past the round: neither the window's opening nor the top of an hour.
      const soon = timed.filter((task) => dueIn(task) > 0 && dueIn(task) === leadOf(task));
      if (soon.length) add(composeMessages(only(soon, dayKey), types, RUN_MINUTES + 1, minute));
      const due = timed.filter((task) => dueIn(task) === 0);
      if (due.length) add(composeMessages(only(due, dayKey), types, RUN_MINUTES + 1, minute));

      const isRound = offset % RUN_MINUTES === 0 && (offset === 0 || day <= 0);
      if (!isRound) continue;

      // Something rang as due within the last half hour: the next nag can wait its turn.
      const justRang = timed.some((task) => dueIn(task) <= 0 && dueIn(task) > -Math.min(RUN_MINUTES, offset + 1));
      add(
        composeMessages(workOn({ tasks, habits, plans }, dayKey), types, offset, minute)
          .filter(({ tag }) => tag !== "udo-task-lead" && !(tag === "udo-tasks" && justRang)),
      );
      if (offset === 0 && types.exams !== false) {
        const nudge = composeExamNudge({ exams, focusDays, dayKey });
        if (nudge) add([nudge]);
      }
    }
  }

  return queue;
};
