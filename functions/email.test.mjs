import { existsSync } from "node:fs";
// Daily summary email.   node --test functions/email.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { composeDigest, isSendTime, minutesOfTime, unsubscribeSignature, verifyUnsubscribe } from "./src/email/emailCore.js";

const base = { name: "Haneesh Varma", dayKey: "2026-10-21", unsubscribeUrl: "https://x/unsub?u=1&s=abc" };

test("nothing due means no email at all", () => {
  assert.equal(composeDigest({ ...base }), null);
  assert.equal(composeDigest({ ...base, tasks: [{ title: "later", dueDate: "2026-10-25" }] }), null);
});

test("lists overdue, today, plans and habits, with a plain subject", () => {
  const e = composeDigest({
    ...base,
    tasks: [{ title: "Lab report", dueDate: "2026-10-20" }, { title: "Physics", dueDate: "2026-10-21", dueTime: "09:30" }],
    habits: [{ title: "Read 20 min" }],
    plans: [{ title: "Gym" }],
  });
  assert.equal(e.subject, "Today: 1 due today, 1 overdue, 1 habit to tick");
  assert.match(e.text, /Good morning, Haneesh\./);
  assert.match(e.text, /OVERDUE\n- Lab report/);
  assert.match(e.text, /- Physics · 09:30/);
  assert.match(e.html, /Read 20 min/);
  assert.match(e.text, /unsub\?u=1&s=abc/);
});

test("titles can't inject HTML", () => {
  const e = composeDigest({ ...base, habits: [{ title: "<script>alert(1)</script>" }] });
  assert.ok(!e.html.includes("<script>"));
  assert.ok(e.html.includes("&lt;script&gt;"));
});

test("long lists are cut to six with a count", () => {
  const habits = Array.from({ length: 9 }, (_, i) => ({ title: `Habit ${i}` }));
  const e = composeDigest({ ...base, habits });
  assert.match(e.text, /and 3 more/);
  assert.ok(!e.text.includes("Habit 8"));
});

test("unsubscribe links are signed per account", () => {
  const sig = unsubscribeSignature("u1", "a-long-enough-secret");
  assert.equal(verifyUnsubscribe("u1", sig, "a-long-enough-secret"), true);
  assert.equal(verifyUnsubscribe("u2", sig, "a-long-enough-secret"), false);
  assert.equal(verifyUnsubscribe("u1", "nope", "a-long-enough-secret"), false);
  assert.equal(verifyUnsubscribe("u1", sig, ""), false);
});

test("it sends in the half hour after the chosen time, across midnight too", () => {
  assert.equal(minutesOfTime("07:30"), 450);
  assert.equal(minutesOfTime("bad"), 450);
  assert.equal(isSendTime(450, 450), true);
  assert.equal(isSendTime(479, 450), true);
  assert.equal(isSendTime(480, 450), false);
  assert.equal(isSendTime(449, 450), false);
  assert.equal(isSendTime(5, minutesOfTime("23:50")), true);
});

import { composeMonthly, countMonth, previousMonth } from "./src/email/monthlyCore.js";

test("the monthly report covers last month, on the 1st only", () => {
  assert.deepEqual(previousMonth("2026-11-01"), { start: "2026-10-01", end: "2026-10-31", monthKey: "2026-10", label: "October 2026" });
  assert.equal(previousMonth("2027-01-01").start, "2026-12-01");
  assert.equal(previousMonth("2026-11-02"), null);
});

test("counts the month and writes it plainly", () => {
  const range = previousMonth("2026-11-01");
  const counts = countMonth({
    tasksDone: 7,
    habits: [{ logs: { "2026-10-02": true, "2026-09-30": true } }],
    plans: [{ date: "2026-10-03", completed: true }, { date: "2026-10-04" }],
    expenses: [{ date: "2026-10-05", type: "income", amountMinor: 500000 }, { date: "2026-10-06", amount: 249 }],
    focusDays: [{ date: "2026-10-07", minutes: 150, subjects: { Physics: 120, Maths: 30 } }],
  }, range);
  assert.equal(counts.checkIns, 1);
  assert.equal(counts.plansDone, 1);
  assert.equal(counts.moneyOut, 24900);
  assert.deepEqual(counts.topSubject, { name: "Physics", minutes: 120 });
  const email = composeMonthly({ name: "Haneesh Varma", counts, label: range.label, unsubscribeUrl: "https://x/u" });
  assert.equal(email.subject, "Your October 2026 on U.Do");
  assert.match(email.text, /Focus time: 2h 30m — mostly Physics/);
  assert.match(email.text, /₹5,000 · ₹249/);
});

test("an empty month sends nothing", () => {
  assert.equal(composeMonthly({ counts: countMonth({}, previousMonth("2026-11-01")), label: "October 2026", unsubscribeUrl: "x" }), null);
});

// ---------------------------------------------------------------- exam nudge
import { composeExamNudge, daysBetween, shiftDay, subjectMinutes } from "./src/notifications/examNudge.js";

test("exam nudge: days between date keys, across months", () => {
  assert.equal(daysBetween("2026-10-29", "2026-11-01"), 3);
  assert.equal(daysBetween("2026-10-22", "2026-10-22"), 0);
  assert.equal(shiftDay("2026-11-01", -13), "2026-10-19");
});

test("exam nudge: subject time matches loosely", () => {
  const days = [{ subjects: { Physics: 40, Maths: 10 } }, { subjects: { " physics ": 35 } }];
  assert.equal(subjectMinutes(days, "PHYSICS"), 75);
  assert.equal(subjectMinutes(days, ""), 0);
});

test("exam nudge: only on 7, 3, 2, 1 and 0 days out", () => {
  const at = (date) => composeExamNudge({ exams: [{ title: "Physics final", date, subject: "Physics" }], focusDays: [], dayKey: "2026-10-22" });
  assert.equal(at("2026-10-27"), null); // 5 days
  assert.equal(at("2026-10-29").title, "Physics final is in 7 days");
  assert.equal(at("2026-10-23").title, "Physics final is tomorrow");
  assert.equal(at("2026-10-22").title, "Physics final is today");
  assert.equal(at("2026-10-21"), null); // past
});

test("exam nudge: says how much was studied, and counts the rest", () => {
  const message = composeExamNudge({
    exams: [
      { title: "Chem quiz", date: "2026-10-29", subject: "Chemistry" },
      { title: "Physics final", date: "2026-10-25", subject: "Physics" },
    ],
    focusDays: [{ subjects: { Physics: 80 } }],
    dayKey: "2026-10-22",
  });
  assert.equal(message.title, "Physics final is in 3 days");
  assert.equal(message.body, "1h 20m on Physics in the last two weeks. Plus 1 more coming up.");
  assert.equal(message.url, "/focus");

  const none = composeExamNudge({ exams: [{ title: "Bio test", date: "2026-10-23", subject: "Biology" }], focusDays: [], dayKey: "2026-10-22" });
  assert.equal(none.body, "No Biology focus time logged yet — start a session?");
});

import { composeAccountEmail, composeDeleted, composeWelcome } from "./src/email/accountCore.js";
import { BILLING_EMAILS, composeBillingEmail } from "./src/email/billingCore.js";

test("account emails carry their own link, safely, in both versions", () => {
  const link = "https://u-do-0.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=a\"><script>";
  for (const [kind, words, art] of [["confirm", /Confirm my email/, "confirm"], ["reset", /Choose a new password/, "reset"], ["first", /Welcome to U\.Do\./, "welcome"]]) {
    const e = composeAccountEmail(kind, link);
    assert.ok(e.subject.includes("U.Do"));
    assert.match(e.html, words);
    assert.ok(e.text.includes(link));
    assert.ok(e.html.includes("mode=resetPassword&amp;oobCode=a&quot;&gt;&lt;script&gt;"));
    assert.ok(!e.html.includes("<script>"));
    assert.match(e.html, new RegExp(`/email/${art}\\.gif`));
  }
});

test("welcome: a name can't smuggle anything in, and no name is fine", () => {
  const e = composeWelcome("<b>Ana</b> Rao");
  assert.ok(e.html.includes("Welcome, &lt;b&gt;Ana&lt;/b&gt;."));
  assert.match(composeWelcome("").html, /Welcome to U\.Do\./);
});

test("deleted: mentions Pro and kept records only to someone who paid", () => {
  const free = composeDeleted({ cancelled: false, paid: false });
  assert.ok(!/Pro|tax law/.test(free.text));
  assert.ok(!free.html.includes("border-radius:999px"), "no button: there's no account to open");
  const paid = composeDeleted({ cancelled: true, paid: true });
  assert.match(paid.text, /Pro: Cancelled, nothing more to pay/);
  assert.match(paid.text, /Payment records: Kept, as tax law requires/);
});

test("Pro emails: exact money, dates in India's time, and a picture that exists", () => {
  // 20:00 UTC on 24 January is already the 25th in India.
  const paid = { amountMinor: 9950, paidAtMs: Date.UTC(2026, 11, 25, 6), renewsAtMs: Date.UTC(2027, 0, 24, 20), paymentId: "pay_1" };
  for (const kind of ["started", "renewed"]) {
    const { text } = composeBillingEmail(kind, paid);
    assert.match(text, /Paid: ₹99\.50/);
    assert.match(text, /Date: 25 December 2026/);
    assert.match(text, /Renews: 25 January 2027/);
    assert.match(text, /Payment ID: pay_1/);
    assert.match(text, /until you cancel/);
  }
  assert.match(composeBillingEmail("cancelled", { keepUntilMs: paid.renewsAtMs }).text, /Pro until: 25 January 2027/);
  assert.ok(!composeBillingEmail("cancelled", { keepUntilMs: null }).text.includes("Pro until"));
  assert.match(composeBillingEmail("refunded", { amountMinor: 9950, paymentId: "pay_1" }).text, /Refund: ₹99\.50/);
  for (const kind of BILLING_EMAILS) {
    const { html, text } = composeBillingEmail(kind);
    assert.ok(existsSync(`public/email/${/email\/(\w+)\.gif/.exec(html)[1]}.gif`), kind);
    assert.ok(!/undefined|null|NaN|Invalid/.test(html + text), kind);
    assert.match(text, /\/pricing/);
  }
});
