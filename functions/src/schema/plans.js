/**
 * The one place plan limits and pricing are defined.
 *
 * These are the starting values. What is live is `planLimits/{planId}` in
 * Firestore, which an owner changes on the admin console's Plans screen;
 * publishing this file again never overwrites a number they have set.
 *
 * `null` in a limit means unlimited. `null` for priceMinor means the price
 * has not been decided yet — revenue maths must treat that as unknown rather
 * than as zero.
 */

export const PLAN_IDS = Object.freeze({
  FREE: "free",
  PRO: "pro",
});

export const PLANS = Object.freeze({
  [PLAN_IDS.FREE]: {
    planId: PLAN_IDS.FREE,
    label: "Free",
    priceMinor: 0,
    currency: "INR",
    interval: null,
    adsEnabled: true,
    limits: {
      tasksActive: 50,
      habits: 5,
      financeEntriesPerMonth: 30,
      plannerEventsPerMonth: 20,
      // Never limited: a friendship is written on both people's lists, so a
      // full list on one side would leave the other with half a friendship.
      friends: null,
      aiRequestsPerMonth: 5,
    },
  },
  [PLAN_IDS.PRO]: {
    planId: PLAN_IDS.PRO,
    label: "Pro",
    // Undecided until an owner sets it on the admin console's Plans screen.
    priceMinor: null,
    currency: "INR",
    interval: "monthly",
    adsEnabled: false,
    limits: {
      tasksActive: null,
      habits: null,
      financeEntriesPerMonth: null,
      plannerEventsPerMonth: null,
      friends: null,
      aiRequestsPerMonth: null,
    },
  },
});

/** Counter fields kept on usageCounters/{uid}. Monthly ones reset on rollover. */
export const USAGE_FIELDS = Object.freeze({
  monthly: ["financeEntriesPerMonth", "plannerEventsPerMonth", "aiRequestsPerMonth"],
  lifetime: ["tasksActive", "habits", "friends"],
});

export const DEFAULT_USAGE = Object.freeze({
  tasksActive: 0,
  habits: 0,
  friends: 0,
  financeEntriesPerMonth: 0,
  plannerEventsPerMonth: 0,
  aiRequestsPerMonth: 0,
});

/** Subscription states the admin Subscriptions view groups by. */
export const SUBSCRIPTION_STATUSES = Object.freeze([
  "active",
  "pending",
  "halted",
  "cancelled",
  "expired",
]);

export const PAYMENT_STATUSES = Object.freeze([
  "captured",
  "authorized",
  "failed",
  "refunded",
]);

/** The Free limits an owner can set, and the only ones that are ever enforced. */
export const LIMIT_FIELDS = Object.freeze([
  "tasksActive",
  "habits",
  "financeEntriesPerMonth",
  "plannerEventsPerMonth",
  "aiRequestsPerMonth",
]);

/** Pro because they pay, or because an admin gave it to them until a date. */
export const isPro = (billing, now = Date.now()) =>
  billing?.planId === PLAN_IDS.PRO || (billing?.grantedProUntil?.toMillis?.() || 0) > now;

export const getPlan = (planId) => PLANS[planId] || PLANS[PLAN_IDS.FREE];
