import test from "node:test";
import assert from "node:assert/strict";

import { planReminders } from "./phoneReminders.js";

const WINDOW = { start: "08:00", end: "21:00" };
const NOW = new Date(2026, 11, 25, 7, 0);
const clock = (at) => {
  const date = new Date(at);
  return `${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};
const plan = (work, window = WINDOW, now = NOW) =>
  planReminders(work, window, now).map(({ at, title, body, tag }) => ({ at: clock(at), title, body, tag }));

test("nothing to do rings nothing", () => {
  assert.deepEqual(plan({}), []);
  assert.deepEqual(plan({ tasks: [{ title: "Done", dueDate: "2026-12-25", status: "done" }, { title: "Someday", dueDate: "" }] }), []);
});

test("a task with a time rings ahead of it and on the minute, not on the half hour", () => {
  const rings = plan({ tasks: [{ title: "Physics test", dueDate: "2026-12-26", dueTime: "14:10", leadMinutes: 45 }] });
  const [lead, due] = rings;
  assert.deepEqual(lead, { at: "26 13:25", title: "Coming up", body: "Physics test — in 45 minutes.", tag: "udo-task-lead" });
  assert.deepEqual(due, { at: "26 14:10", title: "Due now", body: "Physics test", tag: "udo-tasks" });
  // Left undone, the days after open with it as overdue.
  assert.deepEqual(rings.slice(2).map(({ at, title }) => `${at} ${title}`), ["27 08:00 Overdue", "28 08:00 Overdue", "29 08:00 Overdue", "30 08:00 Overdue", "31 08:00 Overdue"]);
});

test("after ringing as due, the next nag waits for the round half an hour on", () => {
  const tasks = [{ title: "Call home", dueDate: "2026-12-25", dueTime: "14:10", leadMinutes: 0 }];
  const today = plan({ tasks }).filter(({ at }) => at.startsWith("25"));
  assert.deepEqual(today.slice(0, 3).map(({ at }) => at), ["25 14:10", "25 15:00", "25 15:30"]);
});

test("today nags every half hour and hour; later days, unseen, only open", () => {
  const rings = plan({ tasks: [{ title: "Essay", dueDate: "2026-12-25" }], habits: [{ title: "Read", logs: {} }] });
  const on = (day, tag) => rings.filter((ring) => ring.at.startsWith(day) && ring.tag === tag).map(({ at }) => at.slice(3));
  assert.equal(on("25", "udo-tasks").length, 27);
  assert.deepEqual(on("25", "udo-habits").slice(0, 3), ["08:00", "09:00", "10:00"]);
  assert.deepEqual(on("26", "udo-tasks"), ["08:00"]);
  assert.deepEqual(on("26", "udo-habits"), ["08:00"]);
});

test("a habit ticked today is quiet today and back tomorrow", () => {
  const rings = plan({ habits: [{ title: "Read", logs: { "2026-12-25": true } }] });
  assert.equal(rings[0].at, "26 08:00");
});

test("nothing rings outside the window, or in the past", () => {
  const tasks = [{ title: "Late call", dueDate: "2026-12-25", dueTime: "22:30" }];
  assert.ok(plan({ tasks }).every(({ at }) => at.slice(3) >= "08:00" && at.slice(3) <= "21:00"));
  assert.equal(plan({ tasks: [{ title: "Essay", dueDate: "2026-12-25" }] }, WINDOW, new Date(2026, 11, 25, 20, 40))[0].at, "25 21:00");
});

test("a task due before the window opened still gets the opening round", () => {
  const tasks = [{ title: "Early run", dueDate: "2026-12-25", dueTime: "07:50" }];
  assert.equal(plan({ tasks }, WINDOW, new Date(2026, 11, 25, 7, 55))[0].at, "25 08:00");
});

test("a window past midnight carries on into the new day", () => {
  const rings = plan({ tasks: [{ title: "Night shift", dueDate: "2026-12-24" }] }, { start: "22:00", end: "02:00" }, new Date(2026, 11, 25, 0, 10));
  assert.deepEqual(rings.slice(0, 5).map(({ at }) => at), ["25 00:30", "25 01:00", "25 01:30", "25 02:00", "25 22:00"]);
});

test("switched-off kinds stay off; plans and exams come once, at the opening", () => {
  const work = {
    tasks: [{ title: "Essay", dueDate: "2026-12-25", dueTime: "10:00" }],
    plans: [{ title: "Lab", date: "2026-12-25" }],
    exams: [{ title: "Maths final", date: "2026-12-28", subject: "" }],
  };
  assert.deepEqual(
    plan(work, { ...WINDOW, types: { tasks: false } }).map(({ at, title }) => `${at} ${title}`),
    ["25 08:00 Today's plan", "25 08:00 Maths final is in 3 days", "26 08:00 Maths final is in 2 days", "27 08:00 Maths final is tomorrow", "28 08:00 Maths final is today"],
  );
});
