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
const fixture = (env = config, active = false, { extra = {}, answer = () => subscription } = {}) => {
  const calls = [], writes = [], provider = [], mails = [];
  const documents = {
    "planLimits/pro": { priceMinor: { integerValue: "1099" }, currency: text("INR"), razorpayPlanId: text("plan_fixture"),
      seller: { mapValue: { fields: { name: text("Fixture") } } } },
    "billing/alice": active ? { planId: text("pro"), subscriptionStatus: text("active"),
      currentPeriodEnd: { timestampValue: new Date(Date.now() + 86400000).toISOString() },
      subscriptionId: text(subscription.id) } : { planId: text("free") },
    "subscriptions/sub_example": { uid: text("alice"), status: text("active") },
    ...extra,
  };
  const send = async (url, init) => {
    calls.push(url);
    if (url.endsWith(":commit")) {
      const batch = JSON.parse(init.body).writes;
      writes.push(batch);
      for (const entry of batch) documents[entry.update.name.split("/documents/")[1]] = entry.update.fields;
      return Response.json({ writeResults: [{ updateTime: "next" }] });
    }
    if (url.endsWith(":runQuery")) {
      const { collectionId } = JSON.parse(init.body).structuredQuery.from[0];
      return Response.json([{ readTime: "now" }, ...Object.entries(documents).filter(([path]) => path.startsWith(collectionId + "/"))
        .map(([path, fields]) => ({ document: { name: "x/documents/" + path, fields, updateTime: "before" } }))]);
    }
    const fields = documents[url.split("/documents/")[1]];
    return fields ? Response.json({ fields, updateTime: "before" }) : new Response(null, { status: 404 });
  };
  const pay = async (url, init) => {
    provider.push([url, init.body && JSON.parse(init.body)]);
    const result = answer(url, init);
    return typeof result === "number" ? new Response(null, { status: result }) : Response.json(result);
  };
  const service = paymentService(env, send, pay, (uid, kind, data) => { mails.push([uid, kind, data]); });
  const run = (name, data = {}, user = claims, headers = {}) => service.handle(new Request("https://example.org/" + name,
    { method: "POST", body: JSON.stringify(data), headers }), user);
  let events = 0;
  // What Razorpay would send, signed the way it signs.
  const hook = (type, sub, payment, created_at = 2e9) => {
    const event = { event: type, created_at, payload: { subscription: sub && { entity: { ...subscription, ...sub } }, payment: payment && { entity: payment } } };
    return run("razorpayWebhook", event, null, { "x-razorpay-event-id": "event" + ++events,
      "x-razorpay-signature": createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET).update(JSON.stringify(event)).digest("hex") });
  };
  return { run, calls, writes, provider, service, documents, mails, hook };
};

test("disabled or partially configured payments never contact providers", async () => {
  for (const env of [{}, { ...config, PAYMENTS_ENABLED: "false" }, { ...config, RAZORPAY_WEBHOOK_SECRET: "" }]) {
    const { run, calls, provider, service } = fixture(env);
    for (const path of ["createProSubscription", "confirmProSubscription", "cancelProSubscription", "razorpayWebhook", "cancelUserSubscription"])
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

const soon = Math.floor(Date.now() / 1000) + 30 * 86400;
const paid = { id: "pay_1", status: "captured", amount: 1099, currency: "INR", created_at: soon - 30 * 86400 };
const agreed = { agreed: true, termsVersion: TERMS_VERSION, priceMinor: 1099 };

test("someone who paid gets Pro even if our own record of the checkout was lost", async () => {
  const { hook, documents, mails } = fixture(config, false, { extra: {
    "billing/alice": { planId: text("free"), subscriptionStatus: text("creating") }, "subscriptions/sub_example": undefined } });
  delete documents["subscriptions/sub_example"];
  assert.equal((await hook("subscription.charged", { status: "active", current_end: soon, paid_count: 1 }, paid)).status, 200);
  assert.equal(documents["billing/alice"].planId.stringValue, "pro");
  assert.equal(documents["subscriptions/sub_example"].uid.stringValue, "alice");
  assert.equal(documents["payments/pay_1"].amountMinor.integerValue, "1099");
  assert.deepEqual(mails.map(([uid, kind]) => [uid, kind]), [["alice", "started"]]);
});

test("an event for nobody we know is acknowledged, so Razorpay keeps the webhook on", async () => {
  const { hook, documents, mails } = fixture();
  assert.equal((await hook("subscription.activated", { id: "sub_stranger", status: "active", notes: {} })).status, 200);
  assert.equal(documents["billing/alice"].planId.stringValue, "free");
  assert.equal(mails.length, 0);
});

test("late news and news of an older subscription never take Pro away", async () => {
  const { hook, documents } = fixture(config, true);
  await hook("subscription.charged", { status: "active", current_end: soon, paid_count: 2 }, paid, 2e9);
  await hook("subscription.halted", { status: "halted" }, null, 2e9 - 10);
  await hook("subscription.cancelled", { id: "sub_old", status: "cancelled" }, null, 2e9 + 10);
  assert.equal(documents["billing/alice"].planId.stringValue, "pro");
  assert.equal(documents["billing/alice"].subscriptionId.stringValue, "sub_example");
  await hook("subscription.halted", { status: "halted" }, null, 2e9 + 10);
  assert.equal(documents["billing/alice"].planId.stringValue, "free");
  await hook("subscription.cancelled", { status: "cancelled" }, null, 2e9 + 20);
  await hook("subscription.activated", { status: "active", current_end: soon }, null, 2e9 + 30);
  assert.equal(documents["billing/alice"].planId.stringValue, "free"); // One that ended can't come back.
});

test("a checkout that got stuck frees itself after two minutes, a second tap doesn't", async () => {
  const stuck = ago => fixture(config, false, { extra: { "billing/alice": { planId: text("free"),
    subscriptionStatus: text("creating"), updatedAt: { timestampValue: new Date(Date.now() - ago).toISOString() } } } });
  const tapped = stuck(5000);
  assert.equal((await tapped.run("createProSubscription", agreed)).status, 409);
  assert.equal(tapped.provider.length, 0);
  assert.equal((await stuck(180000).run("createProSubscription", agreed)).status, 200);
});

test("no second subscription while the first can still charge", async () => {
  const bill = { "billing/alice": { planId: text("free"), subscriptionStatus: text("pending"), subscriptionId: text("sub_example") } };
  const paying = fixture(config, false, { extra: bill, answer: () => ({ ...subscription, status: "authenticated" }) });
  assert.equal((await paying.run("createProSubscription", agreed)).status, 409);
  assert.equal(paying.provider.length, 1);
  const down = fixture(config, false, { extra: bill, answer: () => 500 });
  assert.equal((await down.run("createProSubscription", agreed)).status, 503);
  assert.equal(down.writes.length, 0);
});

test("cancelling everything stops each live subscription, or throws", async () => {
  const { service, provider, documents } = fixture(config, true, { extra: {
    "subscriptions/sub_second": { uid: text("alice"), status: text("pending") },
    "subscriptions/sub_over": { uid: text("alice"), status: text("cancelled") } } });
  await service.cancelAll("alice");
  assert.deepEqual(provider.map(([url, body]) => [url.split("/").at(-2), body.cancel_at_cycle_end]), [["sub_example", 0], ["sub_second", 0]]);
  assert.equal(documents["subscriptions/sub_second"].status.stringValue, "cancelled");
  await service.cancelAll("alice");
  assert.equal(provider.length, 2);

  // Razorpay says 400 both for one that is over and for one it won't cancel. Only the first is fine.
  const refused = status => fixture(config, true, { answer: (url) => url.endsWith("/cancel") ? 400 : { ...subscription, status } }).service.cancelAll("alice");
  await refused("cancelled");
  await assert.rejects(refused("active"));
  await assert.rejects(fixture(config, true, { answer: () => 500 }).service.cancelAll("alice"));
  await assert.rejects(fixture({}, true).service.cancelAll("alice"));
  await fixture({}, false, { extra: { "subscriptions/sub_example": { uid: text("alice"), status: text("cancelled") } } }).service.cancelAll("alice");
});

test("one broken account doesn't stop the daily check for the rest", async () => {
  const old = { timestampValue: new Date(Date.now() - 9 * 86400000).toISOString() };
  const bill = id => ({ planId: text("pro"), subscriptionStatus: text("active"), subscriptionId: text(id), currentPeriodEnd: old });
  const { service, documents, mails } = fixture(config, false, {
    extra: { "billing/alice": bill("sub_broken"), "billing/bob": bill("sub_bob"), "subscriptions/sub_bob": { uid: text("bob"), status: text("active") } },
    answer: url => url.endsWith("sub_broken") ? 500 : { ...subscription, id: "sub_bob", status: "cancelled", notes: { uid: "bob" } } });
  await service.overdue();
  assert.equal(documents["billing/alice"].planId.stringValue, "pro");
  assert.equal(documents["billing/bob"].planId.stringValue, "free");
  assert.deepEqual(mails.map(([uid, kind]) => [uid, kind]), [["bob", "ended"]]);
});

test("someone who paid gets Pro without waiting for the webhook, and only for their own payment", async () => {
  const bill = { "billing/alice": { planId: text("free"), subscriptionStatus: text("pending"), subscriptionId: text("sub_example") } };
  const ask = async (sub, extra = bill) => {
    const { run, documents, mails, provider, hook } = fixture(config, false, { extra, answer: () => ({ ...subscription, current_end: soon, ...sub }) });
    const { pro } = await (await run("confirmProSubscription")).json();
    return { pro, plan: documents["billing/alice"].planId.stringValue, documents, mails, provider, hook };
  };
  const paidUp = await ask({ status: "active" });
  assert.deepEqual([paidUp.pro, paidUp.plan], [true, "pro"]);
  assert.equal(Date.parse(paidUp.documents["billing/alice"].currentPeriodEnd.timestampValue), soon * 1000);
  // The webhook coming in afterwards still sends the receipt, and only that.
  assert.equal(paidUp.mails.length, 0);
  await paidUp.hook("subscription.charged", { status: "active", current_end: soon, paid_count: 1 }, paid, Math.floor(Date.now() / 1000) - 60);
  assert.deepEqual(paidUp.mails.map(([, kind]) => kind), ["started"]);
  assert.equal(paidUp.documents["billing/alice"].planId.stringValue, "pro");

  for (const sub of [{ status: "created" }, { status: "authenticated" }, { status: "active", notes: { uid: "bob" } }]) {
    const { pro, plan } = await ask(sub);
    assert.deepEqual([pro, plan], [false, "free"]);
  }
  const never = await ask({ status: "active" }, {});
  assert.deepEqual([never.pro, never.provider.length], [false, 0]);
});

test("Pro bought with a test card ends once the live keys are in", async () => {
  const old = { timestampValue: new Date(Date.now() - 9 * 86400000).toISOString() };
  const after = async key => {
    const { service, documents } = fixture({ ...config, RAZORPAY_KEY_ID: key }, false, { answer: () => 400, extra: {
      "billing/alice": { planId: text("pro"), subscriptionStatus: text("active"), subscriptionId: text("sub_example"), currentPeriodEnd: old } } });
    await service.overdue();
    return documents["billing/alice"].planId.stringValue;
  };
  assert.equal(await after("rzp_live_fixture"), "free");
  assert.equal(await after("rzp_test_fixture"), "pro");
});

test("cancelling says until when Pro lasts", async () => {
  const { run, mails, documents } = fixture(config, true);
  const end = Date.parse(documents["billing/alice"].currentPeriodEnd.timestampValue);
  assert.equal((await run("cancelProSubscription")).status, 200);
  assert.deepEqual(mails, [["alice", "cancelled", { keepUntilMs: end }]]);
});
