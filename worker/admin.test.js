import test from "node:test";
import assert from "node:assert/strict";
import { handleAdmin } from "./admin.js";
import { PLANS } from "../functions/src/schema/plans.js";

const root = "projects/u-do-0/databases/(default)/documents/";
const owner = { sub: "boss", admin: true, adminRole: "owner", firebase: { sign_in_second_factor: "totp" } };
const bill = { planId: { stringValue: "free" }, createdAt: { timestampValue: "2026-01-01T00:00:00Z" } };
const doc = (path, fields) => ({ name: root + path, updateTime: "2026-01-01T00:00:00Z", fields });
function fixture({ user = {}, stored = { "billing/me": bill }, history = false, failAudit = false, env = {}, pay = assert.fail } = {}) {
  const calls = [];
  const writes = [];
  async function send(env, url, init) {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, body });
    if (url.endsWith("accounts:lookup")) return Response.json({ users: [{ localId: "me", ...user }] });
    if (url.endsWith("accounts:update")) return Response.json({ localId: "me" });
    if (url.includes("accounts:batchGet?")) return Response.json({
      users: [{ localId: "me" }, { localId: "new" }], nextPageToken: "second",
    });
    if (url.endsWith(":batchGet")) return Response.json(body.documents.map(name => {
      const path = name.slice(root.length);
      return stored[path] ? { found: doc(path, stored[path]) } : { missing: name };
    }).reverse());
    if (url.endsWith(":runAggregationQuery"))
      return Response.json([{ result: { aggregateFields: { total: { integerValue: "3" } } } }]);
    if (url.endsWith(":runQuery")) {
      const id = body.structuredQuery.from[0].collectionId;
      if (id === "billing") return Response.json(["me", "you"].map(uid => ({ document: doc("billing/" + uid, bill) })));
      if (history) return Response.json([{ document: doc(id + "/sub_one", { secret: { stringValue: "hidden" }, status: { stringValue: "active" } }) }]);
      return Response.json([{ readTime: "now" }]);
    }
    if (url.endsWith("/billing/me")) return Response.json(doc("billing/me", stored["billing/me"]));
    if (url.endsWith(":commit")) {
      if (failAudit) return new Response(null, { status: 403 });
      writes.push(...body.writes);
      return Response.json({});
    }
    throw new Error("Unexpected request");
  }
  const invoke = (method, body = {}, claims = {}) => handleAdmin(
    new Request("https://example.org/" + method, { method: "POST", body: JSON.stringify(body) }),
    env, { ...owner, ...claims }, send, pay,
  );
  return { invoke, calls, writes };
}

test("roles and TOTP are checked before contacting Google", async () => {
  const { invoke, calls } = fixture();
  for (const [name, claims] of [["listAdminUsers", { firebase: {} }], ["setAdminClaim", { adminRole: "admin" }],
    ["setUserPlan", { adminRole: "support" }], ["backfillBilling", { admin: false }]])
    assert.equal((await invoke(name, {}, claims)).status, 403);
  assert.equal(calls.length, 0);
});

test("pagination uses timestamp and uid together. Search excludes unrelated attributes", async () => {
  const { invoke, calls } = fixture({ user: { email: "me@example.org", passwordHash: "hidden" } });
  const page = await (await invoke("listAdminUsers", { limit: 1 })).json();
  assert.equal(page.users.length, 1);
  assert.equal(page.nextCursor.uid, "me");
  await invoke("listAdminUsers", { cursor: page.nextCursor });
  assert.equal(calls[2].body.structuredQuery.startAt.values[1].referenceValue, root + "billing/me");
  const result = await (await invoke("findAdminUser", { term: "me@example.org" })).json();
  assert.equal(result.users[0].uid, "me");
  assert.ok(!JSON.stringify(result).includes("hidden"));
});

test("details only expose allowed fields after a successful audit write", async () => {
  const { invoke, writes } = fixture({ history: true, user: { customAttributes: '{"other":"hidden"}' } });
  const result = await (await invoke("getAdminUserDetail", { uid: "me" })).json();
  assert.equal(result.friendsCount, 3);
  assert.ok(!JSON.stringify(result).includes("hidden"));
  assert.equal(writes[0].update.fields.action.stringValue, "user.view");
  assert.equal((await fixture({ failAudit: true }).invoke("getAdminUserDetail", { uid: "me" })).status, 503);
});

test("role changes retain other custom claims and fail closed on missing audit", async () => {
  const body = { targetUid: "me", role: "support" };
  const { invoke, calls, writes } = fixture({ user: { customAttributes: '{"existing":true}' } });
  assert.equal((await invoke("setAdminClaim", body)).status, 200);
  const update = calls.find(call => call.url.endsWith("accounts:update")).body;
  assert.deepEqual(JSON.parse(update.customAttributes), { existing: true, admin: true, adminRole: "support" });
  assert.ok(Number(update.validSince) > 0);
  assert.deepEqual(writes.map(w => w.update.fields.outcome.stringValue), ["pending", "success"]);
  const failed = fixture({ failAudit: true });
  assert.equal((await failed.invoke("setAdminClaim", body)).status, 503);
  assert.ok(!failed.calls.some(call => call.url.endsWith("accounts:update")));
});

const env = { PAYMENTS_ENABLED: "true", RAZORPAY_KEY_ID: "rzp_test_fixture",
  RAZORPAY_KEY_SECRET: "local-example-only", RAZORPAY_WEBHOOK_SECRET: "local-webhook-fixture" };

test("blocking someone who pays cancels their subscription first, or doesn't block them", async () => {
  const body = { uid: "me", disabled: true };
  const failed = fixture({ history: true, env, pay: async () => new Response(null, { status: 500 }) });
  assert.equal((await failed.invoke("setUserDisabled", body)).status, 503);
  assert.ok(!failed.calls.some(call => call.url.endsWith("accounts:update")));
  const asked = [];
  const { invoke, calls } = fixture({ history: true, env, pay: async url => { asked.push(url); return Response.json({}); } });
  assert.equal((await invoke("setUserDisabled", body)).status, 200);
  assert.deepEqual(asked, ["https://api.razorpay.com/v1/subscriptions/sub_one/cancel"]);
  assert.equal(calls.find(call => call.url.endsWith("accounts:update")).body.disableUser, true);
});

test("free grants only update the gift date and an admin cannot block another admin", async () => {
  const { invoke, writes } = fixture({ user: { customAttributes: '{"admin":true}' } });
  assert.equal((await invoke("setUserDisabled", { uid: "me", disabled: true }, { adminRole: "admin" })).status, 403);
  assert.equal((await invoke("setUserPlan", { uid: "me", months: 1 })).status, 200);
  assert.deepEqual(writes[0].updateMask.fieldPaths, ["grantedProUntil", "updatedAt"]);
  assert.equal(writes[1].update.fields.action.stringValue, "plan.grant");
});

test("backfill creates missing records without overwriting existing billing or usage", async () => {
  const { invoke, writes, calls } = fixture({ stored: { "billing/me": bill, "usageCounters/new": {} } });
  const result = await (await invoke("backfillBilling", { pageToken: "first" })).json();
  assert.deepEqual(result, { ok: true, scanned: 2, created: 1, nextPageToken: "second" });
  assert.match(calls[0].url, /nextPageToken=first/);
  assert.deepEqual(writes.slice(0, 2).map(w => w.update.name), [root + "usageCounters/me", root + "billing/new"]);
  assert.ok(writes.every(w => w.currentDocument.exists === false));
});

test("seeding preserves current limits, and limits can't be enforced", async () => {
  const stored = { "planLimits/free": { limits: { mapValue: { fields: { habits: { integerValue: "42" } } } } } };
  const { invoke, writes } = fixture({ stored });
  assert.equal((await invoke("seedPlanLimits")).status, 200);
  assert.equal(writes[0].update.fields.limits.mapValue.fields.habits.integerValue, "42");
  assert.equal((await invoke("updatePlans", { enforced: true, limits: PLANS.free.limits })).status, 409);
  assert.equal((await invoke("updatePlans", { limits: PLANS.free.limits })).status, 200);
});

test("a price needs the seller's details and Razorpay, and makes the matching plan once", async () => {
  const seller = { legalName: "Asha Rao", address: "12 Lake Road, Pune", phone: "+91 98765 43210",
    email: "asha@example.org", grievanceOfficer: "Asha Rao", auditedOn: "2026-01-01" };
  const body = { priceMinor: 9900, seller, limits: PLANS.free.limits };
  const made = [];
  const pay = async (url, init) => { made.push([url, JSON.parse(init.body)]); return Response.json({ id: "plan_new" }); };
  assert.equal((await fixture().invoke("updatePlans", body)).status, 409);
  const { invoke, writes } = fixture({ env, pay });
  assert.equal((await invoke("updatePlans", { ...body, seller: { ...seller, address: "" } })).status, 409);
  assert.equal((await invoke("updatePlans", { ...body, priceMinor: 99 })).status, 400);
  assert.equal(made.length + writes.length, 0);
  assert.deepEqual(await (await invoke("updatePlans", body)).json(), { ok: true, testMode: true });
  assert.equal(made[0][0], "https://api.razorpay.com/v1/plans");
  assert.equal(made[0][1].item.amount, 9900);
  const { fields } = writes.find(write => write.update.name.endsWith("planLimits/pro")).update;
  assert.equal(fields.priceMinor.integerValue, "9900");
  assert.equal(fields.razorpayPlanId.stringValue, "plan_new");
  assert.equal((await fixture({ env, pay: assert.fail, stored: { "planLimits/pro": fields } }).invoke("updatePlans", body)).status, 200);
  const down = fixture({ env, pay: async () => new Response(null, { status: 500 }) });
  assert.equal((await down.invoke("updatePlans", body)).status, 503);
  assert.equal(down.writes.length, 0);
});
