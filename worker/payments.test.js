import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { paymentService } from "./payments.js";
import { TERMS_VERSION } from "../src/utils/consent.js";

const config = { PAYMENTS_ENABLED: "true", RAZORPAY_KEY_ID: "rzp_test_fixture",
  RAZORPAY_KEY_SECRET: "local-example-only", RAZORPAY_WEBHOOK_SECRET: "local-webhook-fixture" };
const claims = { sub: "alice" };
const subscription = { id: "sub_example", plan_id: "plan_fixture", status: "created", notes: { uid: "alice" } };
const text = stringValue => ({ stringValue });
const fixture = (env = config, active = false) => {
  const calls = [], writes = [], provider = [];
  const documents = {
    "planLimits/pro": { priceMinor: { integerValue: "1099" }, currency: text("INR"), razorpayPlanId: text("plan_fixture"),
      seller: { mapValue: { fields: { name: text("Fixture") } } } },
    "billing/alice": active ? { planId: text("pro"), subscriptionStatus: text("active"),
      currentPeriodEnd: { timestampValue: new Date(Date.now() + 86400000).toISOString() },
      subscriptionId: text(subscription.id) } : { planId: text("free") },
    "subscriptions/sub_example": { uid: text("alice"), status: text("active") },
  };
  const send = async (url, init) => {
    calls.push(url);
    if (url.endsWith(":commit")) {
      const batch = JSON.parse(init.body).writes;
      writes.push(batch);
      for (const entry of batch) documents[entry.update.name.split("/documents/")[1]] = entry.update.fields;
      return Response.json({ writeResults: [{ updateTime: "next" }] });
    }
    const fields = documents[url.split("/documents/")[1]];
    return fields ? Response.json({ fields, updateTime: "before" }) : new Response(null, { status: 404 });
  };
  const pay = async (url, init) => {
    provider.push([url, JSON.parse(init.body)]);
    return Response.json(subscription);
  };
  const service = paymentService(env, send, pay);
  const run = (name, data = {}, user = claims, headers = {}) => service.handle(new Request("https://example.org/" + name,
    { method: "POST", body: JSON.stringify(data), headers }), user);
  return { run, calls, writes, provider, service };
};

test("disabled or partially configured payments never contact providers", async () => {
  for (const env of [{}, { ...config, PAYMENTS_ENABLED: "false" }, { ...config, RAZORPAY_WEBHOOK_SECRET: "" }]) {
    const { run, calls, provider, service } = fixture(env);
    for (const path of ["createProSubscription", "cancelProSubscription", "razorpayWebhook", "cancelUserSubscription"])
      assert.equal((await run(path)).status, 503);
    await service.overdue();
    assert.equal(calls.length + provider.length, 0);
  }
});

test("requires current price and terms before conditionally reserving checkout", async () => {
  const { run, writes, provider } = fixture();
  const data = { agreed: true, termsVersion: TERMS_VERSION, priceMinor: 1099 };
  assert.equal((await run("createProSubscription", { ...data, priceMinor: 1 })).status, 409);
  assert.equal((await run("createProSubscription", { ...data, agreed: false })).status, 409);
  assert.equal(provider.length, 0);
  const response = await run("createProSubscription", data);
  assert.equal((await response.json()).subscriptionId, subscription.id);
  assert.equal(writes[0][0].currentDocument.updateTime, "before");
  assert.equal(writes[1][1].currentDocument.updateTime, "next");
  assert.equal(provider[0][1].notes.uid, "alice");
});

test("admin cancellation requires TOTP, retains the paid period and records an audit row", async () => {
  const { run, provider, writes } = fixture(config, true);
  const actor = { sub: "admin", admin: true, adminRole: "owner" };
  assert.equal((await run("cancelUserSubscription", { uid: "alice" }, actor)).status, 403);
  actor.firebase = { sign_in_second_factor: "totp" };
  assert.equal((await run("cancelUserSubscription", { uid: "alice" }, actor)).status, 200);
  assert.equal(provider[0][1].cancel_at_cycle_end, 1);
  assert.equal(writes[0][0].update.fields.planId, undefined);
  assert.equal(writes[0][1].update.fields.action.stringValue, "subscription.cancel");
});

test("raw signed cancellation keeps paid time and commits the receipt exactly once", async () => {
  const { run, writes, calls } = fixture(config, true);
  const event = { event: "subscription.cancelled", payload: { subscription: { entity: { ...subscription, status: "cancelled" } } } };
  const headers = { "x-razorpay-event-id": "event123", "x-razorpay-signature": "0".repeat(64) };
  assert.equal((await run("razorpayWebhook", event, null, headers)).status, 401);
  assert.equal(calls.length, 0);
  headers["x-razorpay-signature"] = createHmac("sha256", config.RAZORPAY_WEBHOOK_SECRET)
    .update(JSON.stringify(event)).digest("hex");
  for (let i = 0; i < 2; i++) assert.equal((await run("razorpayWebhook", event, null, headers)).status, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0][1].update.fields.planId.stringValue, "pro");
  assert.equal(writes[0][2].currentDocument.exists, false);
});
