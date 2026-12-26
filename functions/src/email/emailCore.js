import { createHmac, timingSafeEqual } from "node:crypto";

import { APP_URL, escape, layout, row } from "./layout.js";

/**
 * The daily summary email, as plain data: who it's for, what's due, and the
 * subject, HTML and text that say it. No network, so it can be tested.
 */

const SHOWN = 6;

/** Unsubscribe links are signed per account, so nobody can unsubscribe someone else. */
export const unsubscribeSignature = (uid, secret) =>
  createHmac("sha256", secret).update(`unsubscribe:${uid}`).digest("hex").slice(0, 32);

export const verifyUnsubscribe = (uid, signature, secret) => {
  if (!uid || !signature || !secret) return false;
  const expected = Buffer.from(unsubscribeSignature(uid, secret));
  const given = Buffer.from(String(signature));
  return expected.length === given.length && timingSafeEqual(expected, given);
};

/** "07:30" → 450; anything else → the fallback. */
export const minutesOfTime = (value, fallback = 7 * 60 + 30) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || ""));
  if (!match) return fallback;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes >= 0 && minutes < 1440 ? minutes : fallback;
};

/** True during the half hour after the chosen time, so each 30-minute run sends once. */
export const isSendTime = (currentMinutes, chosenMinutes, runMinutes = 30) => {
  const since = (currentMinutes - chosenMinutes + 1440) % 1440;
  return since < runMinutes;
};

const list = (items, render) => {
  const shown = items.slice(0, SHOWN);
  const more = items.length - shown.length;
  return { shown: shown.map(render), more };
};

/**
 * The email for one person, or null when there's nothing to say — an empty
 * "nothing due" email every morning is how a sender gets marked as spam.
 */
export const composeDigest = ({ name, tasks = [], habits = [], plans = [], dayKey, unsubscribeUrl }) => {
  const overdue = tasks.filter((task) => task.dueDate && task.dueDate < dayKey);
  const today = tasks.filter((task) => task.dueDate === dayKey);
  if (!overdue.length && !today.length && !habits.length && !plans.length) return null;

  const first = String(name || "").trim().split(/\s+/)[0];
  const greeting = first ? `Good morning, ${first}.` : "Good morning.";

  const sections = [
    ["Overdue", overdue, (task) => task.title || "Untitled task"],
    ["Due today", today, (task) => (task.dueTime ? `${task.title || "Untitled task"} · ${task.dueTime}` : task.title || "Untitled task")],
    ["Planned for today", plans, (plan) => plan.title || "Untitled plan"],
    ["Habits to tick", habits, (habit) => habit.title || "Untitled habit"],
  ].filter(([, items]) => items.length);

  const counts = [
    today.length ? `${today.length} due today` : null,
    overdue.length ? `${overdue.length} overdue` : null,
    habits.length ? `${habits.length} ${habits.length === 1 ? "habit" : "habits"} to tick` : null,
  ].filter(Boolean);
  const subject = counts.length ? `Today: ${counts.join(", ")}` : `Today: ${plans.length} planned`;

  const text = [
    greeting,
    "",
    ...sections.flatMap(([title, items, render]) => {
      const { shown, more } = list(items, render);
      return [title.toUpperCase(), ...shown.map((line) => `- ${line}`), ...(more ? [`  and ${more} more`] : []), ""];
    }),
    `Open U.Do: ${APP_URL}/`,
    "",
    "You asked for this daily summary in U.Do. Stop these emails:",
    unsubscribeUrl,
  ].join("\n");

  // An empty ring in front of each line, like the list it came from.
  const block = ([title, items, render]) => {
    const { shown, more } = list(items, render);
    return [
      row(escape(title), "padding:26px 0 8px;font-size:13px;font-weight:600;color:#8f8f8f;"),
      ...shown.map((line) => row(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="32" valign="top" style="padding-top:3px"><div style="width:16px;height:16px;border:1.5px solid #6c6c6c;border-radius:50%"></div></td><td style="font:inherit;color:#f4f4f4">${escape(line)}</td></tr></table>`,
        "padding:12px 0;border-top:1px solid #262626;"
      )),
      more ? row(`and ${more} more`, "padding:8px 0 0 32px;font-size:14px;color:#8f8f8f;") : "",
    ].join("\n");
  };

  const html = layout({
    art: "morning",
    preview: subject,
    title: greeting,
    intro: "Here's what today holds.",
    body: sections.map(block).join("\n"),
    button: { label: "Open U.Do", url: `${APP_URL}/` },
    footer: `You asked for this daily summary in U.Do. <a href="${escape(unsubscribeUrl)}" style="color:#bababa">Stop these emails</a> or change the time in Profile → Reminders and email.`,
  });

  return { subject, text, html };
};
