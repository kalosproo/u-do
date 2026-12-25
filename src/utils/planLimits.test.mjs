import test from "node:test";
import assert from "node:assert/strict";

import { activeLimits, isPro } from "./planLimits.js";
import { isPro as serverIsPro, LIMIT_FIELDS } from "../../functions/src/schema/plans.js";
import { LIMIT_LABEL } from "./planLimits.js";

const NOW = Date.parse("2026-12-25T10:00:00Z");
const at = (iso) => ({ toMillis: () => Date.parse(iso) });
const free = { enforced: true, limits: { habits: 5, financeEntriesPerMonth: 30, tasksActive: null } };

test("nothing is limited until an owner turns limits on", () => {
  assert.deepEqual(activeLimits({ free: { ...free, enforced: false }, usage: { counters: { habits: 99 } } }, NOW), []);
  assert.deepEqual(activeLimits({ free: undefined }, NOW), []);
});

test("Pro has no limits, whether paid for or given", () => {
  assert.deepEqual(activeLimits({ free, billing: { planId: "pro" } }, NOW), []);
  assert.deepEqual(activeLimits({ free, billing: { planId: "free", grantedProUntil: at("2027-01-01") } }, NOW), []);
  assert.equal(activeLimits({ free, billing: { planId: "free", grantedProUntil: at("2026-12-01") } }, NOW).length, 2);
});

test("counts what is used, and an empty limit is no limit", () => {
  const usage = { monthKey: "2026-12", counters: { habits: 5, financeEntriesPerMonth: 12, tasksActive: 400 } };
  assert.deepEqual(activeLimits({ free, usage }, NOW).map(({ field, cap, used }) => [field, used, cap]), [
    ["habits", 5, 5],
    ["financeEntriesPerMonth", 12, 30],
  ]);
});

test("last month's count is not this month's", () => {
  const usage = { monthKey: "2026-11", counters: { habits: 5, financeEntriesPerMonth: 30 } };
  const used = Object.fromEntries(activeLimits({ free, usage }, NOW).map((limit) => [limit.field, limit.used]));
  assert.deepEqual(used, { habits: 5, financeEntriesPerMonth: 0 });
});

test("the app and the server agree on who is Pro and what can be limited", () => {
  const accounts = [undefined, {}, { planId: "pro" }, { planId: "free", grantedProUntil: null }, { grantedProUntil: at("2027-01-01") }, { grantedProUntil: at("2025-01-01") }];
  for (const billing of accounts) assert.equal(isPro(billing, NOW), serverIsPro(billing, NOW));
  assert.deepEqual(Object.keys(LIMIT_LABEL), [...LIMIT_FIELDS]);
});
