import assert from "node:assert/strict";
import test from "node:test";

import { daySentence, sunHeight, timedToday } from "./homeDay.js";

const today = new Date(2026, 11, 22, 10, 0);
const exam = (date) => [{ title: "Physics midterm", date }];

test("the day in one sentence", () => {
  assert.equal(
    daySentence({ tasks: 3, habits: 2, plans: 1, exams: exam("2027-01-03") }, today),
    "Three tasks due, two habits and one plan left today. Physics midterm in 12 days."
  );
  assert.equal(daySentence({ tasks: 1 }, today), "One task due.");
  assert.equal(daySentence({ tasks: 12, habits: 1 }, today), "12 tasks due and one habit left today.");
  assert.equal(daySentence({ exams: exam("2026-12-23") }, today), "Nothing left for today. Physics midterm tomorrow.");
  assert.equal(daySentence({ exams: exam("2027-03-01") }, today), "Nothing left for today.");
});

test("only today's things with a real time are placed, in order", () => {
  const placed = timedToday(
    {
      tasks: [
        { id: "a", title: "Essay", dueDate: "2026-12-22", dueTime: "17:30", status: "todo" },
        { id: "b", title: "No time", dueDate: "2026-12-22" },
        { id: "c", title: "Tomorrow", dueDate: "2026-12-23", dueTime: "09:00" },
      ],
      plans: [{ id: "d", title: "Gym", date: "2026-12-22", time: "06:15", completed: true }],
      classes: [{ id: "e", subject: "Physics", day: 2, start: "11:00", end: "12:00" }, { id: "f", subject: "Maths", day: 3, start: "09:00", end: "10:00" }],
    },
    today
  );
  assert.deepEqual(placed.map((item) => [item.id, item.start, item.done]), [["plan-d", 375, true], ["class-e", 660, false], ["task-a", 1050, false]]);
});

test("the sun is up at noon and down at night", () => {
  assert.ok(sunHeight(12 * 60) > 0.99);
  assert.ok(Math.abs(sunHeight(6.25 * 60)) < 1e-9);
  assert.ok(sunHeight(23 * 60) < 0);
});
