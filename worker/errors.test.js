import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ErrorStore, listErrors, reportError } from "./errors.js";

function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let alarm = null;
  const store = new ErrorStore({ storage: {
    sql: { exec(sql, ...args) {
      const rows = db.prepare(sql).all(...args);
      return { toArray: () => rows };
    } },
    transactionSync: fn => fn(),
    getAlarm: () => alarm,
    setAlarm: when => { alarm = when; },
  } });
  const env = { ERROR_STORE: { getByName: () => ({
    fetch: (url, init) => store.fetch(new Request(url, init)),
  }) } };
  const send = (report, uid = "private-uid") => reportError(new Request("https://example.org/", {
    method: "POST", body: JSON.stringify(report),
  }), env, uid);
  const list = async () => (await (await listErrors(env)).json()).errors;
  return { db, send, list, store, alarm: () => alarm };
}

test("rejects unauthenticated, empty and oversized reports before storage", async t => {
  const { send, list, alarm } = setup(t);
  assert.equal((await send({ message: "issue" }, "")).status, 401);
  assert.equal((await send({ message: " " })).status, 400);
  assert.equal((await send({ message: "x".repeat(25_000) })).status, 400);
  assert.equal(alarm(), null);
  assert.deepEqual(await list(), []);
});

test("scrubs account details, clips stacks and deduplicates by day and first frame", async t => {
  const { send, list, db } = setup(t);
  const day = Date.UTC(2026, 0, 1);
  t.mock.method(Date, "now", () => day);
  const report = {
    message: "a@example.com 1234567 private-uid Bearer example-secret",
    stack: " at render (https://example.org/p?key=private)\n" + "x".repeat(5000),
    route: "/home?secret=private", severity: "critical", uid: "private-uid",
  };
  await send(report);
  Date.now.mock.mockImplementation(() => day + 10);
  await send(report);
  const [entry] = await list();
  assert.equal(entry.count, 2);
  assert.equal(entry.firstSeenAt, day);
  assert.equal(entry.createdAt, day + 10);
  assert.equal(entry.stack.length, 3000);
  assert.equal(entry.severity, "error");
  assert.equal(entry.route, "/home");
  assert.doesNotMatch(JSON.stringify(entry), /private|example-secret|1234567|a@example/);
  assert.notEqual(db.prepare("SELECT account FROM quota").get().account, "private-uid");
  Date.now.mock.mockImplementation(() => day + 86400000);
  await send(report);
  assert.equal((await list()).length, 2);
});

test("enforces per-account quotas and prunes expired records automatically", async t => {
  const { send, alarm, db, list, store } = setup(t);
  const start = Date.now();
  t.mock.method(Date, "now", () => start);
  const report = { message: "failed" };
  for (let i = 0; i < 20; i++) assert.equal((await send(report)).status, 200);
  assert.equal((await send(report)).status, 429);
  assert.equal((await send(report, "other")).status, 200);
  assert.equal(alarm(), start + 3600000);
  Date.now.mock.mockImplementation(() => start + 3600000);
  await store.alarm();
  assert.equal(db.prepare("SELECT count(*) AS n FROM quota").get().n, 0);
  assert.equal((await send(report)).status, 200);
  Date.now.mock.mockImplementation(() => start + 31 * 86400000);
  assert.deepEqual(await list(), []);
  await store.alarm();
  assert.equal(db.prepare("SELECT count(*) AS n FROM reports").get().n, 0);
});

test("retains at most 500 entries and lists the latest 100", async t => {
  const { send, db, list } = setup(t);
  for (let i = 0; i < 501; i++) await send({ message: "error-" + i }, "user-" + Math.floor(i / 20));
  assert.equal(db.prepare("SELECT count(*) AS n FROM reports").get().n, 500);
  const rows = await list();
  assert.equal(rows.length, 100);
  assert.equal(rows[0].message, "error-500");
});
