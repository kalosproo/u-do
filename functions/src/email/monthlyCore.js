import { APP_URL, escape, layout, row } from "./layout.js";

/**
 * The monthly report email, from plain data. The Firestore reads happen in
 * email.js; this only counts and writes, so it can be tested.
 */

const minutesLabel = (m) => {
  const total = Math.round(m || 0);
  const h = Math.floor(total / 60);
  return h ? `${h}h ${total % 60}m` : `${total}m`;
};

const rupees = (minor) => `₹${Math.round((minor || 0) / 100).toLocaleString("en-IN")}`;

const amountMinor = (entry) =>
  Number.isSafeInteger(entry.amountMinor) ? entry.amountMinor : Math.round((Number(entry.amount) || 0) * 100);

/** Last month's range when `dayKey` is the 1st, else null. */
export const previousMonth = (dayKey) => {
  const [y, m, d] = dayKey.split("-").map(Number);
  if (d !== 1) return null;
  const start = new Date(Date.UTC(y, m - 2, 1));
  const end = new Date(Date.UTC(y, m - 1, 0));
  const key = (date) => date.toISOString().slice(0, 10);
  return {
    start: key(start),
    end: key(end),
    monthKey: key(start).slice(0, 7),
    label: start.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
  };
};

export const countMonth = ({ tasksDone = 0, habits = [], plans = [], expenses = [], focusDays = [] }, range) => {
  const inRange = (key) => key && key >= range.start && key <= range.end;
  let checkIns = 0;
  habits.forEach((habit) => {
    checkIns += Object.entries(habit.logs || {}).filter(([key, done]) => done && inRange(key)).length;
  });
  const monthPlans = plans.filter((plan) => inRange(plan.date));
  const money = expenses.filter((entry) => inRange(entry.date));
  const subjects = {};
  let focusMinutes = 0;
  focusDays.filter((day) => inRange(day.date)).forEach((day) => {
    focusMinutes += day.minutes || 0;
    Object.entries(day.subjects || {}).forEach(([name, m]) => {
      subjects[name] = (subjects[name] || 0) + (Number(m) || 0);
    });
  });
  const top = Object.entries(subjects).sort((a, b) => b[1] - a[1])[0];
  return {
    tasksDone,
    checkIns,
    plansDone: monthPlans.filter((p) => p.completed).length,
    plansTotal: monthPlans.length,
    moneyIn: money.filter((e) => e.type === "income").reduce((s, e) => s + amountMinor(e), 0),
    moneyOut: money.filter((e) => e.type !== "income").reduce((s, e) => s + amountMinor(e), 0),
    hasMoney: money.length > 0,
    focusMinutes,
    topSubject: top ? { name: top[0], minutes: top[1] } : null,
  };
};

/** The email, or null for a month with nothing in it. */
export const composeMonthly = ({ name, counts, label, unsubscribeUrl }) => {
  const c = counts;
  if (!c.tasksDone && !c.checkIns && !c.plansTotal && !c.hasMoney && !c.focusMinutes) return null;

  const first = String(name || "").trim().split(/\s+/)[0];
  const rows = [
    ["Tasks finished", String(c.tasksDone)],
    ["Focus time", minutesLabel(c.focusMinutes) + (c.topSubject ? ` — mostly ${c.topSubject.name}` : "")],
    ["Habit check-ins", String(c.checkIns)],
    ["Plans kept", c.plansTotal ? `${c.plansDone} of ${c.plansTotal}` : "—"],
    ["Money in · out", c.hasMoney ? `${rupees(c.moneyIn)} · ${rupees(c.moneyOut)}` : "—"],
  ];
  const subject = `Your ${label} on U.Do`;
  const text = [
    first ? `Hi ${first}, here's your ${label}.` : `Here's your ${label}.`,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    `Open U.Do: ${APP_URL}/`,
    "",
    "You asked for this monthly report in U.Do. Stop these emails:",
    unsubscribeUrl,
  ].join("\n");

  const html = layout({
    art: "month",
    preview: `${c.tasksDone} tasks finished, ${minutesLabel(c.focusMinutes)} of focus.`,
    title: `Your ${label}.`,
    intro: first ? `Here's how it went, ${first}.` : "Here's how it went.",
    body: rows.map(([k, v], i) => row(
      `<div style="font-size:14px;color:#8f8f8f">${escape(k)}</div><div style="font-size:22px;line-height:1.35;font-weight:600;letter-spacing:-.02em;color:#f4f4f4">${escape(v)}</div>`,
      i ? "padding:14px 0;border-top:1px solid #262626;" : "padding:28px 0 14px;"
    )).join("\n"),
    button: { label: "Open U.Do", url: `${APP_URL}/` },
    footer: `You asked for this monthly report in U.Do. <a href="${escape(unsubscribeUrl)}" style="color:#bababa">Stop these emails</a> or change it in Profile → Reminders and email.`,
  });

  return { subject, text, html };
};
