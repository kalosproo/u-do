import test from "node:test";
import assert from "node:assert/strict";

import { cardAge, checkedIn, friendWeek, habitWeek, streakUnit } from "./friendWeek.js";

const today = new Date(2026, 8, 14, 10);
const daysAgo = (days) => new Date(2026, 8, 14 - days, 23, 30);
const daily = (dots) => ({ frequency: "daily", streak: 1, dots: [...dots].map((dot) => dot === "1") });

test("a card's age counts calendar days, not 24-hour spans", () => {
  assert.equal(cardAge({ updatedAt: daysAgo(1) }, today), 1);
  assert.equal(cardAge({ updatedAt: today }, today), 0);
  assert.equal(cardAge({}, today), null);
});

test("an old card's dots move back and the days since stay unknown", () => {
  assert.deepEqual(habitWeek(daily("0000111"), 2), [false, false, true, true, true, null, null]);
  assert.deepEqual(habitWeek(daily("1111111"), 9), Array(7).fill(null));
});

test("weekly dots stay put and stay out of the daily week", () => {
  const weekly = { ...daily("1111111"), frequency: "weekly" };
  assert.deepEqual(habitWeek(weekly, 3), Array(7).fill(true));
  assert.deepEqual(friendWeek({ habits: [weekly], updatedAt: today }, today), Array(7).fill(null));
});

test("a day is the share of daily habits kept", () => {
  const summary = { habits: [daily("1000001"), daily("1000000")], updatedAt: today };
  assert.deepEqual(friendWeek(summary, today), [1, 0, 0, 0, 0, 0, 0.5]);
  assert.deepEqual(friendWeek(null, today), Array(7).fill(null));
});

test("the headline streak takes its unit from the habit that holds it", () => {
  const habits = [{ frequency: "daily", streak: 2 }, { frequency: "weekly", streak: 7 }];
  assert.equal(streakUnit({ longestStreak: 7, habits }), "weeks");
  assert.equal(streakUnit({ longestStreak: 1, habits: [{ frequency: "daily", streak: 1 }] }), "day");
});

test("last seen reads like a person would say it", () => {
  assert.equal(checkedIn({ updatedAt: daysAgo(1) }, today), "Checked in yesterday");
  assert.equal(checkedIn({ updatedAt: daysAgo(3) }, today), "Checked in 3 days ago");
  assert.equal(checkedIn({ updatedAt: daysAgo(12) }, today), "Checked in 2 Sep");
  assert.equal(checkedIn({}, today), "");
});
