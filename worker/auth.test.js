import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { AuthLimiter, authorizeAttempt } from "./auth.js";

// Run the Durable Object queries on an isolated SQLite database per test.
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let alarm = null;
  const limiter = new AuthLimiter({ storage: {
    sql: { exec(query, ...args) {
      const rows = db.prepare(query).all(...args);
      return { toArray: () => rows };
    } },
    transactionSync(fn) {
      db.exec("BEGIN");
      try {
        const allowed = fn();
        db.exec("COMMIT");
        return allowed;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    getAlarm: () => alarm,
    setAlarm: time => { alarm = time; },
  } });
  const env = { AUTH_LIMITER: { getByName: () => ({
    fetch: (url, init) => limiter.fetch(new Request(url, init)),
  }) } };
  const attempt = (data, ip = "192.0.2.1") => authorizeAttempt(new Request("https://test.invalid/", {
    method: "POST",
    headers: { "CF-Connecting-IP": ip, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }), env);
  return { attempt, db, limiter, scheduled: () => alarm };
}

test("rejects invalid addresses and oversized requests before consuming quota", async t => {
  const { attempt, scheduled } = fixture(t);
  assert.deepEqual(await (await attempt({ email: "bad" })).json(), { policyCode: "INVALID_EMAIL" });
  assert.equal((await attempt({ email: "x".repeat(5000) })).status, 400);
  assert.equal(scheduled(), null);
});

test("normalizes addresses, enforces the email cap and avoids partial writes", async t => {
  const { attempt, db } = fixture(t);
  const batch = await Promise.all(Array.from({ length: 10 }, () =>
    attempt({ email: " A@Example.org ", deviceId: "d1" })));
  assert.ok(batch.every(r => r.status === 200));
  const blocked = await attempt({ email: "a@example.org", deviceId: "d2" }, "192.0.2.2");
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), { policyCode: "RATE_LIMITED" });
  assert.equal(db.prepare("SELECT count(*) AS n FROM attempts WHERE n=10 AND length(id)=32").get().n, 3);
  assert.equal(db.prepare("SELECT count(*) AS n FROM attempts").get().n, 3);
});

test("Google attempts count by device and edge IP without shared placeholder counters", async t => {
  const { attempt } = fixture(t);
  for (let i = 0; i < 15; i++) assert.equal((await attempt({ mode: "google", deviceId: "browser" })).status, 200);
  assert.equal((await attempt({ mode: "google", deviceId: "browser" }, "192.0.2.2")).status, 429);
  for (let i = 0; i < 5; i++) assert.equal((await attempt({ mode: "google" })).status, 200);
  assert.equal((await attempt({ mode: "google" })).status, 429);
  assert.equal((await attempt({ mode: "google" }, "192.0.2.3")).status, 200);
});

test("fixed windows expire even if the cleanup alarm runs late", async t => {
  const { attempt, db, limiter, scheduled } = fixture(t);
  const start = Date.now();
  t.mock.method(Date, "now", () => start);
  assert.equal((await attempt({ mode: "google" })).status, 200);
  assert.equal(scheduled(), start + 900000);
  Date.now.mock.mockImplementation(() => start + 900001);
  assert.equal((await attempt({ mode: "google" })).status, 200);
  assert.equal(db.prepare("SELECT n FROM attempts").get().n, 1);
  Date.now.mock.mockImplementation(() => start + 1800002);
  await limiter.alarm();
  assert.equal(db.prepare("SELECT count(*) AS n FROM attempts").get().n, 0);
});
