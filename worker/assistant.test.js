import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { askAssistant, AssistantMeter } from "./assistant.js";

const sample = { prompt: "example private question", consent: true };

function fixture(t, { billing, plan, offline = false } = {}) {
  const databases = new Map();
  const calls = [];
  const reads = [];
  const env = {
    AI: { run(model, args) {
      calls.push({ model, args });
      return { response: "example answer" };
    } },
    AI_METER: { getByName(uid) {
      if (!databases.has(uid)) databases.set(uid, new DatabaseSync(":memory:"));
      const db = databases.get(uid);
      const meter = new AssistantMeter({ storage: {
        transactionSync: fn => fn(),
        sql: { exec(query, ...args) {
          const rows = db.prepare(query).all(...args);
          return { toArray: () => rows };
        } },
      } });
      return { fetch: (url, init) => meter.fetch(new Request(url, init)) };
    } },
  };
  t.after(() => { for (const db of databases.values()) db.close(); });
  async function send(url, init) {
    reads.push([url, init.headers.Authorization]);
    if (offline) throw new Error("offline");
    const fields = url.endsWith("/planLimits/free") ? plan : billing;
    return fields ? Response.json({ fields }) : new Response(null, { status: 404 });
  }
  const ask = (body = sample, uid = "alice", token = "test-token", method = "POST") =>
    askAssistant(new Request("https://example.org/askAssistant", {
      method, body: method === "POST" ? JSON.stringify(body) : undefined,
    }), env, uid, token, send);
  return { ask, env, databases, calls, reads };
}

test("rejects unauthenticated, oversized and non-consenting requests before reading plans or calling AI", async t => {
  const { ask, reads, calls } = fixture(t);
  assert.equal((await ask(sample, "", "")).status, 401);
  assert.equal((await ask(sample, "alice", "token", "GET")).status, 405);
  for (const body of [{ prompt: "hello" }, { ...sample, consent: "true" }, { ...sample, uid: "other" },
    { ...sample, prompt: " " }, { ...sample, prompt: "x".repeat(24001) }, { ...sample, prompt: "x".repeat(150000) }])
    assert.equal((await ask(body)).status, 400);
  assert.equal(reads.length, 0);
  assert.equal(calls.length, 0);
});

test("uses caller credentials only for Firestore and passes only the consented prompt to the model", async t => {
  const { ask, calls, reads, databases } = fixture(t);
  const response = await ask();
  assert.deepEqual(await response.json(), { text: "example answer" });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(reads.length, 2);
  assert.ok(reads.every(([url, auth]) => url.startsWith("https://firestore.googleapis.com/v1/projects/u-do-0/") &&
    auth === "Bearer test-token"));
  assert.deepEqual(calls, [{
    model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    args: { messages: [{ role: "user", content: sample.prompt }], temperature: 0.2, max_tokens: 1536 },
  }]);
  const row = databases.get("alice").prepare("SELECT * FROM meter").get();
  assert.ok(!JSON.stringify(row).includes(sample.prompt));
});

test("uses per-account default cap when plan reads fail and resets at midnight in India", async t => {
  const { ask, calls } = fixture(t, { offline: true });
  let now = Date.parse("2026-02-28T18:29:59Z");
  t.mock.method(Date, "now", () => now);
  const responses = await Promise.all(Array.from({ length: 6 }, () => ask()));
  assert.equal(calls.length, 5);
  const denial = await responses.find(response => response.status === 429).json();
  assert.equal(denial.limit, "aiRequestsPerMonth");
  assert.equal(denial.code, "functions/resource-exhausted");
  assert.equal((await ask(sample, "bob")).status, 200);
  now += 1000;
  assert.equal((await ask()).status, 200);
});

test("respects an enforced zero limit and still meters Pro over a rolling hour", async t => {
  const plan = {
    enforced: { booleanValue: true },
    limits: { mapValue: { fields: { aiRequestsPerMonth: { integerValue: "0" } } } },
  };
  const free = fixture(t, { plan });
  assert.equal((await free.ask()).status, 429);
  assert.equal(free.calls.length, 0);
  const pro = fixture(t, { plan, billing: { planId: { stringValue: "pro" } } });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  for (let i = 0; i < 30; i++) assert.equal((await pro.ask()).status, 200);
  assert.equal((await pro.ask()).status, 429);
  now += 3600000;
  assert.equal((await pro.ask()).status, 200);
});

test("meter outages fail closed and inference errors stay private", async t => {
  const { ask, env, calls } = fixture(t);
  env.AI_METER.getByName = () => { throw new Error("storage error"); };
  assert.equal((await ask()).status, 503);
  assert.equal(calls.length, 0);
  const upstream = fixture(t);
  upstream.env.AI.run = () => { throw new Error(sample.prompt); };
  const response = await upstream.ask();
  assert.equal(response.status, 503);
  assert.ok(!(await response.text()).includes(sample.prompt));
});
