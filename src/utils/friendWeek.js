import { formatShortDate, fromDateKey, toDateKey, toMillis } from "./dateKeys.js";

const DAYS = 7;

/** Whole days since a friend's card was published: 0 today, null when it never says. */
export const cardAge = (summary, today = new Date()) => {
  const at = toMillis(summary?.updatedAt);
  if (at === null) return null;
  const midnight = (date) => fromDateKey(toDateKey(date));
  return Math.max(0, Math.round((midnight(today) - midnight(new Date(at))) / 86400000));
};

/**
 * A habit's last seven dots, today last. A card is only as fresh as the day it
 * was published, so its dots move back by its age and the days since are null.
 * Weekly dots are weeks, which a few days' age does not move.
 */
export const habitWeek = (habit, age) => {
  const shift = habit.frequency === "weekly" ? 0 : age || 0;
  return Array.from({ length: DAYS }, (_, index) => habit.dots?.[index + shift] ?? null);
};

/** Whether anything on the card has days to show; weekly habits alone do not. */
export const keepsDays = (summary) => (summary?.habits || []).some((habit) => habit.frequency !== "weekly");

/** The share of someone's daily habits kept on each of the last seven days, null where unknown. */
export const friendWeek = (summary, today = new Date()) => {
  const age = cardAge(summary, today);
  const weeks = (summary?.habits || [])
    .filter((habit) => habit.frequency !== "weekly")
    .map((habit) => habitWeek(habit, age));

  return Array.from({ length: DAYS }, (_, index) => {
    const known = weeks.map((week) => week[index]).filter((done) => done !== null);
    return known.length ? known.filter(Boolean).length / known.length : null;
  });
};

/** "day", "weeks"… for a count of a habit's windows. */
export const unitFor = (count, frequency) =>
  `${frequency === "weekly" ? "week" : "day"}${count === 1 ? "" : "s"}`;

/** The unit the headline streak is counted in: that of the habit that holds it. */
export const streakUnit = (summary) =>
  unitFor(
    summary.longestStreak,
    (summary.habits || []).find((habit) => habit.streak === summary.longestStreak)?.frequency
  );

/** "Checked in today", "Checked in 3 days ago", "Checked in 2 Dec". */
export const checkedIn = (summary, today = new Date()) => {
  const age = cardAge(summary, today);
  if (age === null) return "";
  if (age === 0) return "Checked in today";
  if (age === 1) return "Checked in yesterday";
  if (age < DAYS) return `Checked in ${age} days ago`;
  return `Checked in ${formatShortDate(toDateKey(new Date(toMillis(summary.updatedAt))), today)}`;
};

/** Longest streak first; ties fall back to the name so the order never jumps around. */
export const byStreak = (a, b) =>
  (b.summary?.longestStreak || 0) - (a.summary?.longestStreak || 0) ||
  String(a.displayName || "").localeCompare(String(b.displayName || ""));
