/**
 * What Free includes, and whether an account has reached it.
 *
 * The limits come from planLimits/free, which an owner sets in the admin
 * console, and the counts from usageCounters/{uid}, which the server keeps.
 * firestore.rules makes the same check when something is saved; this one is
 * here so people get a reason instead of a refusal.
 */

export const LIMIT_LABEL = {
  tasksActive: "active tasks",
  habits: "habits",
  financeEntriesPerMonth: "money entries this month",
  plannerEventsPerMonth: "plans this month",
  aiRequestsPerMonth: "assistant requests this month",
};

const MONTH_FIELD = {
  financeEntriesPerMonth: "monthKey",
  plannerEventsPerMonth: "monthKey",
  aiRequestsPerMonth: "aiMonthKey",
};

/** "2026-10" in India time, the clock the server counts months on. */
const monthKey = (now) => new Date(now + 330 * 60_000).toISOString().slice(0, 7);

/** Pro because they pay, or because it was given to them until a date. */
export const isPro = (billing, now = Date.now()) =>
  billing?.planId === "pro" || (billing?.grantedProUntil?.toMillis?.() || 0) > now;

/** Each limit that holds for this account, as { field, label, cap, used }. None on Pro, or while limits are off. */
export const activeLimits = ({ free, billing, usage }, now = Date.now()) => {
  if (free?.enforced !== true || isPro(billing, now)) return [];
  return Object.entries(LIMIT_LABEL)
    .filter(([field]) => typeof free.limits?.[field] === "number")
    .map(([field, label]) => {
      const month = MONTH_FIELD[field];
      const current = !month || usage?.[month] === monthKey(now);
      return { field, label, cap: free.limits[field], used: (current && usage?.counters?.[field]) || 0 };
    });
};
