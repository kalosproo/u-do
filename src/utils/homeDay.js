import { toDateKey } from "./dateKeys.js";
import { countdownLabel, daysUntil, upcomingExams } from "./exams.js";
import { classesOn, minutesOf } from "./timetable.js";

/** What Home says about today, and where today's timed things sit. Pure. */

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (n, noun) => `${WORDS[n] || n} ${noun}${n === 1 ? "" : "s"}`;
const sentence = (text) => `${text[0].toUpperCase()}${text.slice(1)}.`;

/** "Three tasks due, two habits and one plan left today. Physics midterm in 12 days." */
export const daySentence = ({ tasks = 0, habits = 0, plans = 0, exams = [] }, today = new Date()) => {
  const parts = [
    tasks ? `${count(tasks, "task")} due` : "",
    habits ? count(habits, "habit") : "",
    plans ? count(plans, "plan") : "",
  ].filter(Boolean);
  const left = parts.length
    ? sentence(new Intl.ListFormat("en-GB").format(parts) + (habits || plans ? " left today" : ""))
    : "Nothing left for today.";

  const [exam] = upcomingExams(exams, today);
  const days = exam ? daysUntil(exam.date, today) : Infinity;
  return days <= 30 ? `${left} ${sentence(`${exam.title} ${countdownLabel(days).toLowerCase()}`)}` : left;
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Today's classes, tasks and plans that have a time, earliest first, in minutes from midnight. */
export const timedToday = ({ tasks = [], plans = [], classes = [] }, today = new Date()) => {
  const key = toDateKey(today);
  return [
    ...classesOn(classes, today.getDay()).map((c) => ({ id: `class-${c.id}`, title: c.subject, start: minutesOf(c.start), end: minutesOf(c.end), done: false })),
    ...tasks
      .filter((task) => task.dueDate === key && TIME.test(task.dueTime))
      .map((task) => ({ id: `task-${task.id}`, title: task.title, start: minutesOf(task.dueTime), done: task.status === "done" })),
    ...plans
      .filter((plan) => plan.date === key && TIME.test(plan.time))
      .map((plan) => ({ id: `plan-${plan.id}`, title: plan.title, start: minutesOf(plan.time), done: Boolean(plan.completed) })),
  ].sort((a, b) => a.start - b.start);
};

/** The sun's height at a minute of the day: 1 at midday, 0 on the horizon, below it at night. */
export const sunHeight = (minute) => {
  const height = Math.cos(((minute / 60 - 12.25) / 12) * Math.PI);
  return height < 0 ? height * 0.6 : height;
};
