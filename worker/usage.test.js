import test from "node:test";
import assert from "node:assert/strict";
import { refreshUsage } from "./usageCore.js";
import { monthKeyFor } from "../functions/src/usage/counters.js";

async function simulate({ previous, billing, disabled, outage, createdAt = 1730000000000 } = {}) {
  let commit, welcomed = 0;
  const calls = [];
  const send = async (url, init) => {
    calls.push(url);
    const data = init?.body && JSON.parse(init.body);
    if (url.endsWith("accounts:lookup"))
      return Response.json({ users: [{ localId: "alice", createdAt: String(createdAt), disabled }] });
    if (url.endsWith("runAggregationQuery")) {
      if (outage) return new Response(null, { status: 503 });
      const query = data.structuredAggregationQuery.structuredQuery;
      const n = query.from[0].collectionId === "tasks" && query.where ? "2" : "7";
      return Response.json([{ result: { aggregateFields: { total: { integerValue: n } } } }]);
    }
    if (url.endsWith(":commit")) {
      commit = data.writes;
      return Response.json({});
    }
    const doc = url.includes("/billing/") ? billing : previous;
    return doc ? Response.json(doc) : new Response(null, { status: 404 });
  };
  const response = await refreshUsage({ method: "POST" }, { sub: "alice" }, send, () => { welcomed++; });
  return { response, calls, commit, welcomed };
}

test("initializes billing only if absent and records actual signup date and active task count", async () => {
  const { response, commit } = await simulate();
  assert.equal(response.status, 200);
  assert.deepEqual(commit[0].currentDocument, { exists: false });
  assert.equal(commit[0].update.fields.planId.stringValue, "free");
  assert.equal(Date.parse(commit[0].update.fields.createdAt.timestampValue), 1730000000000);
  assert.equal(commit[1].update.fields.counters.mapValue.fields.tasksActive.integerValue, "5");
});

test("keeps existing billing and AI usage, applies optimistic concurrency", async () => {
  const { commit } = await simulate({ previous: { updateTime: "v1" }, billing: { planId: "pro" } });
  assert.equal(commit.length, 1);
  assert.deepEqual(commit[0].currentDocument, { updateTime: "v1" });
  assert.ok(!commit[0].updateMask.fieldPaths.includes("counters.aiRequestsPerMonth"));
});

test("skips recent refreshes, disabled users and failed aggregates without writes", async () => {
  const recent = await simulate({ previous: { fields: {
    lastActiveAt: { timestampValue: new Date().toISOString() }, monthKey: { stringValue: monthKeyFor() },
  } } });
  assert.equal(recent.calls.length, 1);
  assert.equal((await simulate({ disabled: true })).response.status, 403);
  const failed = await simulate({ outage: true });
  assert.equal(failed.response.status, 503);
  assert.equal(failed.commit, undefined);
});

test("only a new account's first visit is welcomed", async () => {
  const createdAt = Date.now() - 1000;
  assert.equal((await simulate({ createdAt })).welcomed, 1);
  assert.equal((await simulate({ createdAt, billing: { planId: "free" } })).welcomed, 0);
  assert.equal((await simulate()).welcomed, 0);
});
