import { interpret, verifySignature } from "../functions/src/billing/razorpayCore.js";
import { TERMS_VERSION } from "../src/utils/consent.js";
import { project } from "./firestore.js";
import { googleFetch } from "./google.js";

const root = "projects/" + project + "/databases/(default)/documents";
const base = "https://firestore.googleapis.com/v1/" + root;
const provider = "https://api.razorpay.com/v1/subscriptions";
const enabled = env => env.PAYMENTS_ENABLED === "true" &&
  /^rzp_(test|live)_[a-zA-Z0-9]+$/.test(env.RAZORPAY_KEY_ID) &&
  env.RAZORPAY_KEY_SECRET?.length >= 16 && env.RAZORPAY_WEBHOOK_SECRET?.length >= 16;
const reply = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status, error) => reply(status, { error });
const valid = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const subId = value => valid(value) && value.startsWith("sub_");
const text = stringValue => ({ stringValue });
const integer = n => ({ integerValue: String(n) });
const bool = booleanValue => ({ booleanValue });
const stamp = ms => ({ timestampValue: new Date(ms).toISOString() });
const map = fields => ({ mapValue: { fields } });
const finished = status => ["expired", "cancelled"].includes(status);
const now = () => stamp(Date.now());

function write(path, fields, previous) {
  return {
    update: { name: root + "/" + path, fields: { ...fields, updatedAt: now() } },
    updateMask: { fieldPaths: [...Object.keys(fields), "updatedAt"] },
    currentDocument: previous ? { updateTime: previous.updateTime } : { exists: false },
  };
}

export function paymentService(env, send = (url, init) => googleFetch(env, url, init), pay = fetch) {
  async function db(path, payload) {
    const response = await send(base + path, payload ? { method: "POST", body: JSON.stringify(payload) } : {});
    if (!payload && response.status === 404) return null;
    if (!response.ok) throw new Error("Payment record unavailable");
    return response.json();
  }
  const commit = writes => db(":commit", { writes });
  async function razor(path, payload) {
    const response = await pay(provider + path, {
      method: payload ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(12000),
      headers: { Authorization: "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET),
        "Content-Type": "application/json" },
      body: payload && JSON.stringify(payload),
    });
    if (!response.ok) throw new Error("Provider unavailable");
    return response.json();
  }

  async function create(uid, input) {
    const [plan, bill] = await Promise.all([db("/planLimits/pro"), db("/billing/" + uid)]);
    const fields = plan?.fields;
    const price = Number(fields?.priceMinor?.integerValue);
    const planId = fields?.razorpayPlanId?.stringValue;
    if (!bill || !Number.isSafeInteger(price) || price <= 0 || !valid(planId) ||
        !planId.startsWith("plan_") || !fields.seller?.mapValue?.fields ||
        fields.currency?.stringValue !== "INR") return fail(409, "Pro isn't available yet.");
    if (input?.agreed !== true || input.priceMinor !== price || input.termsVersion !== TERMS_VERSION)
      return fail(409, "Reload the page and agree to the current price and terms.");
    const current = bill.fields;
    const checkout = id => reply(200, { subscriptionId: id, keyId: env.RAZORPAY_KEY_ID, priceMinor: price, currency: "INR" });
    if (current.planId?.stringValue !== "free") return fail(409, "This account already has Pro.");
    if (current.subscriptionStatus?.stringValue === "pending" && subId(current.subscriptionId?.stringValue)) {
      const id = current.subscriptionId.stringValue;
      const prior = await db("/subscriptions/" + id);
      const agreement = prior?.fields?.agreed?.mapValue?.fields;
      if (prior?.fields?.uid?.stringValue === uid && prior.fields.providerPlan?.stringValue === planId &&
          Number(agreement?.priceMinor?.integerValue) === price && Number(agreement?.termsVersion?.integerValue) === TERMS_VERSION) {
        const existing = await razor("/" + id);
        if (existing.id === id && existing.status === "created" && existing.plan_id === planId &&
            existing.notes?.uid === uid) return checkout(id);
      }
    }
    if (current.subscriptionStatus?.stringValue && !finished(current.subscriptionStatus.stringValue))
      return fail(409, "A subscription is already in progress.");
    // Only the winner of this conditional reservation may create a mandate.
    // An ambiguous provider timeout leaves the reservation for manual review.
    const lock = await commit([write("billing/" + uid, { subscriptionStatus: text("creating") }, bill)]);
    const revision = lock.writeResults[0].updateTime;
    const sub = await razor("", { plan_id: planId, total_count: 120, customer_notify: 1, notes: { uid } });
    if (!subId(sub.id) || sub.plan_id !== planId || sub.status !== "created") throw new Error("Unexpected provider reply");
    await commit([
      write("subscriptions/" + sub.id, {
        uid: text(uid), status: text("pending"), provider: text("razorpay"), planId: text("pro"),
        providerPlan: text(planId), createdAt: now(),
        agreed: map({ priceMinor: integer(price), termsVersion: integer(TERMS_VERSION) }),
      }),
      write("billing/" + uid, { subscriptionId: text(sub.id), subscriptionStatus: text("pending"),
        provider: text("razorpay"), cancelAtPeriodEnd: bool(false), currentPeriodEnd: { nullValue: null } },
      { updateTime: revision }),
    ]);
    return checkout(sub.id);
  }

  async function cancel(uid, admin) {
    const bill = await db("/billing/" + uid);
    const id = bill?.fields?.subscriptionId?.stringValue;
    if (!subId(id) || finished(bill.fields.subscriptionStatus?.stringValue))
      return fail(409, "No current subscription.");
    const sub = await db("/subscriptions/" + id);
    if (sub?.fields?.uid?.stringValue !== uid) return fail(409, "Subscription mismatch.");
    if (bill.fields.cancelAtPeriodEnd?.booleanValue) return reply(200, { ok: true });
    const end = Date.parse(bill.fields.currentPeriodEnd?.timestampValue);
    const result = await razor("/" + id + "/cancel", { cancel_at_cycle_end: end <= Date.now() ? 0 : 1 });
    if (result.id !== id) throw new Error("Cancellation unconfirmed");
    const writes = [write("billing/" + uid, { cancelAtPeriodEnd: bool(true) }, bill)];
    if (admin) {
      const requestId = crypto.randomUUID();
      writes.push(write("adminAuditLogs/" + requestId, {
        requestId: text(requestId), adminUid: text(admin.sub), adminRole: text(admin.adminRole),
        adminEmail: text(admin.email || ""), action: text("subscription.cancel"),
        targetUid: text(uid), outcome: text("success"), createdAt: now(),
      }));
    }
    await commit(writes);
    return reply(200, { ok: true });
  }

  async function apply(event, receipt) {
    const writes = [];
    const change = interpret(event);
    const sub = change?.subscription;
    if (sub && subId(sub.id)) {
      const previous = await db("/subscriptions/" + sub.id);
      const uid = previous?.fields?.uid?.stringValue;
      if (!valid(uid) || uid !== change.uid) throw new Error("Unknown subscription");
      const billing = await db("/billing/" + uid);
      const current = billing?.fields;
      const eventTime = Number.isSafeInteger(event.created_at) ? event.created_at : Math.floor(Date.now() / 1000);
      const late = (finished(previous.fields.status?.stringValue) && !finished(sub.status)) ||
        Number(previous.fields.eventTime?.integerValue) > eventTime;
      if (!late) {
        const end = sub.currentPeriodEndMs || Date.parse(current?.currentPeriodEnd?.timestampValue);
        const period = Number.isFinite(end) ? { currentPeriodEnd: stamp(end) } : {};
        writes.push(write("subscriptions/" + sub.id, { ...period, status: text(sub.status), eventTime: integer(eventTime) }, previous));
        if (current?.subscriptionId?.stringValue === sub.id && change.billing) {
          const paidAhead = finished(sub.status) && end > Date.now() &&
            (current.planId?.stringValue === "pro" || change.payment?.status === "captured");
          writes.push(write("billing/" + uid, {
            ...period, provider: text("razorpay"), subscriptionStatus: text(sub.status),
            planId: text(paidAhead ? "pro" : change.billing.planId),
            cancelAtPeriodEnd: bool(paidAhead || (!finished(sub.status) && !!current.cancelAtPeriodEnd?.booleanValue)),
          }, billing));
        }
      }
    }
    const payment = change?.payment;
    const paymentId = payment?.id || change?.refund?.paymentId;
    if (valid(paymentId)) {
      const previous = await db("/payments/" + paymentId);
      const fields = { provider: text("razorpay") };
      if (payment) {
        if (valid(payment.uid)) fields.uid = text(payment.uid);
        if (subId(payment.subscriptionId)) fields.subscriptionId = text(payment.subscriptionId);
        if (payment.amountMinor !== null) fields.amountMinor = integer(payment.amountMinor);
        fields.currency = text(payment.currency);
        if (!previous) fields.createdAt = stamp(payment.createdAtMs || Date.now());
        if (previous?.fields?.status?.stringValue !== "refunded") fields.status = text(payment.status);
      }
      if (change.refund) fields.refundProcessed = bool(true);
      writes.push(write("payments/" + paymentId, fields, previous));
    }
    if (receipt) writes.push(write(receipt, {
      type: text(event.event), status: text(writes.length ? "processed" : "ignored"),
      provider: text("razorpay"), retries: integer(0), createdAt: now(), processedAt: now(),
    }));
    if (writes.length) await commit(writes);
  }

  async function webhook(request) {
    const signature = request.headers.get("x-razorpay-signature");
    const id = request.headers.get("x-razorpay-event-id");
    if (!valid(id) || !/^[a-f0-9]{64}$/.test(signature)) return fail(401, "Invalid webhook.");
    if (Number(request.headers.get("content-length")) > 262144) return fail(413, "Payload too large.");
    const bytes = new Uint8Array(262144);
    let size = 0;
    if (request.body) for await (const chunk of request.body) {
      if (size + chunk.length > bytes.length) return fail(413, "Payload too large.");
      bytes.set(chunk, size);
      size += chunk.length;
    }
    const raw = bytes.subarray(0, size);
    if (!verifySignature(raw, signature, env.RAZORPAY_WEBHOOK_SECRET)) return fail(401, "Invalid webhook.");
    const event = JSON.parse(new TextDecoder().decode(raw));
    if (!event?.event || typeof event.event !== "string") return fail(400, "Invalid event.");
    const path = "webhookEvents/" + id;
    if (!await db("/" + path)) await apply(event, path);
    return reply(200, { ok: true });
  }

  async function handle(request, claims) {
    if (!enabled(env)) return fail(503, "Payments are disabled.");
    if (request.method !== "POST") return fail(405, "POST required.");
    const path = new URL(request.url).pathname;
    try {
      if (path === "/razorpayWebhook") return await webhook(request);
      if (!valid(claims?.sub)) return fail(401, "Sign in again.");
      if (path === "/createProSubscription") return await create(claims.sub, await request.json());
      if (path === "/cancelProSubscription") return await cancel(claims.sub);
      if (path !== "/cancelUserSubscription") return fail(404, "Unknown operation.");
      if (claims.admin !== true || !["admin", "owner"].includes(claims.adminRole) ||
          claims.firebase?.sign_in_second_factor !== "totp") return fail(403, "Admin access required.");
      const { uid } = await request.json();
      return valid(uid) ? await cancel(uid, claims) : fail(400, "Invalid account.");
    } catch {
      return fail(503, "Payment operation unavailable.");
    }
  }

  async function overdue() {
    if (!enabled(env)) return;
    const field = (fieldPath, op, value) => ({ fieldFilter: { field: { fieldPath }, op, value } });
    const rows = await db(":runQuery", { structuredQuery: {
      from: [{ collectionId: "billing" }], limit: 8,
      where: { compositeFilter: { op: "AND", filters: [
        field("planId", "EQUAL", text("pro")),
        field("currentPeriodEnd", "LESS_THAN", stamp(Date.now() - 4 * 86400000)),
      ] } },
      orderBy: [{ field: { fieldPath: "currentPeriodEnd" }, direction: "ASCENDING" }],
    } });
    for (const row of rows) {
      const id = row.document?.fields?.subscriptionId?.stringValue;
      if (!subId(id)) continue;
      const sub = await razor("/" + id);
      if (sub.id === id && sub.status !== "pending")
        await apply({ event: "subscription." + sub.status, payload: { subscription: { entity: sub } } });
    }
  }
  return { handle, overdue };
}

export const handlePayment = (request, env, claims) => paymentService(env).handle(request, claims);
export const checkOverdue = env => paymentService(env).overdue();
