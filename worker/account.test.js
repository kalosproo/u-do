import test from "node:test";
import assert from "node:assert/strict";
import { runAccount } from "./accountCore.js";

const now = Math.floor(Date.now() / 1000);
const root = "projects/u-do-0/databases/(default)/documents/";
function fixture({ user, billing, docs = {}, failCommit = false, failCancel = false } = {}) {
  const events = [];
  const send = async (url, init) => {
    const data = init.body ? JSON.parse(init.body) : null;
    events.push({ url, data });
    if (url.endsWith(":lookup")) return Response.json({ users: [{ localId: "me", ...user }] });
    if (url.endsWith("/billing/me")) return billing
      ? Response.json({ updateTime: "v1", fields: billing }) : new Response(null, { status: 404 });
    if (url.endsWith(":runQuery")) {
      const query = data.structuredQuery;
      const collection = query.from[0].collectionId;
      const list = (docs[collection] || []).slice(0, query.limit);
      return Response.json(list.length ? list.map(path => ({
        document: { name: root + path, updateTime: "v1" },
      })) : [{ readTime: "now" }]);
    }
    if (url.endsWith(":commit") && failCommit) return new Response(null, { status: 409 });
    return Response.json({});
  };
  const run = (claims, path = "deleteMyAccount", body = { confirm: "DELETE" }) => runAccount(
    new Request("https://example.org/" + path, { method: "POST", body: JSON.stringify(body) }),
    { sub: "me", auth_time: now, ...claims }, send, {
      cancel: async uid => { events.push({ url: "cancel", uid }); if (failCancel) throw new Error("Razorpay is down"); },
      erase: async uid => events.push({ url: "erase", uid }),
      farewell: async paid => events.push({ url: "farewell", paid }),
    },
  );
  return { run, events };
}

test("deletion needs fresh authentication and typed confirmation", async () => {
  const { run, events } = fixture();
  assert.equal((await run({ auth_time: now - 301 })).status, 403);
  assert.equal((await run({ sub: "wrong/path" })).status, 401);
  assert.equal((await run({}, undefined, {})).status, 400);
  assert.equal(events.length, 0);
});

test("revoked, disabled and admin identities cannot start cleanup", async () => {
  for (const user of [{ disabled: true }, { validSince: String(now + 1) }, { customAttributes: '{"admin":true}' }]) {
    const { run, events } = fixture({ user });
    assert.ok([401, 403].includes((await run()).status));
    assert.equal(events.length, 1);
  }
});

test("subscriptions are cancelled before anything is deleted, or nothing is", async () => {
  const docs = { tasks: ["users/me/tasks/task"] };
  const failed = fixture({ docs, failCancel: true });
  assert.equal((await failed.run()).status, 503);
  assert.equal(failed.events.at(-1).url, "cancel");
  const { run, events } = fixture({ docs });
  assert.equal((await run()).status, 202);
  assert.ok(events.findIndex(event => event.url === "cancel") < events.findIndex(event => event.url.endsWith(":commit")));
});

test("the goodbye comes last and says whether payment records are kept", async () => {
  for (const payments of [[], ["payments/pay_1"]]) {
    const { run, events } = fixture({ docs: { payments } });
    assert.equal((await run()).status, 200);
    assert.ok(!events.some(event => event.data?.writes?.some(write => write.delete?.includes("/payments/"))));
    assert.deepEqual(events.at(-1), { url: "farewell", paid: payments.length > 0 });
  }
});

test("cleanup batches atomically detach both sides and leave identity intact", async () => {
  const { run, events } = fixture({ docs: {
    friends: ["profiles/me/friends/you"], requests: [], tasks: ["users/me/tasks/task"],
  } });
  assert.equal((await run()).status, 202);
  assert.deepEqual(events.at(-1).data.writes.map(write => write.delete), [
    root + "users/me/tasks/task", root + "profiles/me/friends/you", root + "profiles/you/friends/me",
  ]);
});

test("failed commit never deletes identity and bounded batches resume without a cursor", async () => {
  const docs = { tasks: Array.from({ length: 105 }, (_, i) => "users/me/tasks/" + i) };
  const { run, events } = fixture({ docs });
  assert.equal((await run()).status, 202);
  assert.equal(events.at(-1).data.writes.length, 80);
  docs.tasks.splice(0, 80);
  assert.equal((await run()).status, 202);
  assert.equal(events.at(-1).data.writes.length, 25);
  docs.tasks = [];
  assert.equal((await run()).status, 200);
  assert.equal(events.at(-4).url, "erase");
  assert.ok(events.at(-3).data.writes.some(write => write.delete === root + "profiles/me"));
  assert.ok(events.at(-2).url.endsWith("accounts:delete"));
  assert.deepEqual(events.at(-2).data, { localId: "me" });
  const failed = fixture({ failCommit: true });
  assert.equal((await failed.run()).status, 503);
  assert.ok(failed.events.at(-1).url.endsWith(":commit"));
});

test("remote sign-out revokes only the authenticated user's refresh tokens", async () => {
  const { run, events } = fixture();
  assert.equal((await run({ auth_time: now - 600 }, "signOutEverywhere", { uid: "other" })).status, 200);
  assert.equal(events.length, 2);
  assert.ok(events[1].url.endsWith("accounts:update"));
  assert.equal(events[1].data.localId, "me");
  assert.ok(Number(events[1].data.validSince) >= now);
});
