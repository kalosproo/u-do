import { interpret, verifySignature } from "../functions/src/billing/razorpayCore.js";
import { TERMS_VERSION } from "../src/utils/consent.js";
import { project } from "./firestore.js";
import { logServer } from "./errors.js";
import { googleFetch } from "./google.js";
import { mailService } from "./mail.js";

const root = "projects/" + project + "/databases/(default)/documents";
const base = "https://firestore.googleapis.com/v1/" + root;
const provider = "https://api.razorpay.com/v1";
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
// Razorpay's own names for the ones with a card or UPI mandate behind them.
const charging = status => ["authenticated", "active", "pending", "halted", "paused"].includes(status);
const now = () => stamp(Date.now());

function write(path, fields, previous) {
  return {
    update: { name: root + "/" + path, fields: { ...fields, updatedAt: now() } },
    updateMask: { fieldPaths: [...Object.keys(fields), "updatedAt"] },
    currentDocument: previous ? { updateTime: previous.updateTime } : { exists: false },
  };
}

export function paymentService(env, send = (url, init) => googleFetch(env, url, init), pay = fetch,
  tell = (uid, kind, data) => mailService(env).billing(uid, kind, data)) {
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
    if (!response.ok) throw Object.assign(new Error("Provider unavailable"), { status: response.status });
    return response.json();
  }
  // Razorpay answers 400 for a subscription it doesn't know, such as one from test mode.
  const look = id => razor("/subscriptions/" + id).catch(error => {
    if (error.status === 400) return null;
    throw error;
  });
  // Stops one now. It also answers 400 for one that is already over, which is the outcome wanted.
  async function stop(id) {
    try { await razor("/subscriptions/" + id + "/cancel", { cancel_at_cycle_end: 0 }); }
    catch (error) {
      if (error.status !== 400 || charging((await look(id))?.status)) throw error;
    }
  }
  // Stops everything that could still charge this account, or throws. Deleting or blocking an
  // account calls this first: someone who can't get in must not keep paying.
  async function cancelAll(uid) {
    const [bill, rows] = await Promise.all([db("/billing/" + uid), db(":runQuery", { structuredQuery: {
      from: [{ collectionId: "subscriptions" }], limit: 100,
      where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: text(uid) } },
    } })]);
    const docs = new Map(rows.filter(row => row.document).map(({ document }) => [document.name.split("/").at(-1), document]));
    const live = new Set([...docs].filter(([, doc]) => !finished(doc.fields.status?.stringValue)).map(([id]) => id));
    const { subscriptionId, subscriptionStatus } = bill?.fields || {};
    if (!docs.has(subscriptionId?.stringValue) && !finished(subscriptionStatus?.stringValue)) live.add(subscriptionId?.stringValue);
    const ids = [...live].filter(subId);
    if (!ids.length) return;
    if (!enabled(env)) throw new Error("Payments are disabled");
    for (const id of ids) {
      await stop(id);
      // Remembered so a long deletion asks once. If this is lost, asking again is harmless.
      if (docs.has(id)) await commit([write("subscriptions/" + id, { status: text("cancelled") }, docs.get(id))]).catch(() => {});
    }
  }
  // Razorpay charges what its own plan says, so the plan is always made from the price people see.
  async function createPlan(priceMinor) {
    if (!enabled(env)) return null;
    const { id } = await razor("/plans", { period: "monthly", interval: 1,
      item: { name: "U.Do Pro", amount: priceMinor, currency: "INR" } });
    return { razorpayPlanId: id, razorpayKeyId: env.RAZORPAY_KEY_ID, testMode: env.RAZORPAY_KEY_ID.startsWith("rzp_test_") };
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
    const status = current.subscriptionStatus?.stringValue;
    const last = current.subscriptionId?.stringValue;
    const busy = () => fail(409, "A subscription is already in progress.");
    if (status === "creating") {
      // Two taps at once. Later than that, it's a checkout that never opened, so nobody can have paid for it.
      if (Date.now() - Date.parse(current.updatedAt?.timestampValue) < 120000) return busy();
    } else if (status && !finished(status) && subId(last)) {
      const existing = await look(last);
      if (existing?.status === "created" && existing.plan_id === planId && existing.notes?.uid === uid) {
        const prior = await db("/subscriptions/" + last);
        const agreement = prior?.fields?.agreed?.mapValue?.fields;
        if (prior?.fields?.uid?.stringValue === uid && Number(agreement?.priceMinor?.integerValue) === price &&
            Number(agreement?.termsVersion?.integerValue) === TERMS_VERSION) return checkout(last);
      }
      // Paid a moment ago or still being charged: the webhook is about to say so.
      if (existing && existing.status !== "halted" && charging(existing.status)) return busy();
      if (existing) await stop(last);
    }
    // Only the winner of this conditional reservation may create a mandate.
    const lock = await commit([write("billing/" + uid, { subscriptionStatus: text("creating") }, bill)]);
    const revision = lock.writeResults[0].updateTime;
    const sub = await razor("/subscriptions", { plan_id: planId, total_count: 120, customer_notify: 1, notes: { uid } });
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
    const result = await razor("/subscriptions/" + id + "/cancel", { cancel_at_cycle_end: end <= Date.now() ? 0 : 1 });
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
    // One that ends now is told so when Razorpay confirms it.
    if (!(end <= Date.now())) await tell(uid, "cancelled", { keepUntilMs: end || null });
    return reply(200, { ok: true });
  }

  async function apply(event, receipt) {
    const writes = [];
    const change = interpret(event);
    const sub = subId(change?.subscription?.id) ? change.subscription : null;
    const payment = change?.payment;
    const paymentId = payment?.id || change?.refund?.paymentId;
    const [row, paid] = await Promise.all([sub && db("/subscriptions/" + sub.id),
      valid(paymentId) ? db("/payments/" + paymentId) : null]);
    // Checkout wrote down whose this is. Razorpay's own note covers the time that write was lost,
    // and an unknown one is acknowledged, or Razorpay would retry it and then switch the webhook off.
    const uid = [row?.fields?.uid?.stringValue, change?.uid, paid?.fields?.uid?.stringValue].find(valid);
    const billing = uid ? await db("/billing/" + uid) : null;
    const current = billing?.fields;
    const isPro = current?.planId?.stringValue === "pro";
    const paying = isPro && current.subscriptionStatus?.stringValue === "active";
    const mine = !!sub && current?.subscriptionId?.stringValue === sub.id;
    const end = sub?.currentPeriodEndMs || (mine ? Date.parse(current.currentPeriodEnd?.timestampValue) : NaN);
    let over = false, late = false, paidAhead = false;
    if (sub && uid) {
      const eventTime = Number.isSafeInteger(event.created_at) ? event.created_at : Math.floor(Date.now() / 1000);
      over = finished(row?.fields?.status?.stringValue) && !finished(sub.status);
      late = over || Number(row?.fields?.eventTime?.integerValue) > eventTime;
      if (!late) {
        const period = Number.isFinite(end) ? { currentPeriodEnd: stamp(end) } : {};
        writes.push(write("subscriptions/" + sub.id, { ...period, uid: text(uid), provider: text("razorpay"), planId: text("pro"),
          status: text(sub.status), eventTime: integer(eventTime), ...(!row && { createdAt: now() }) }, row));
        // News of an older subscription must not touch the one they are paying for now.
        if (current && change.billing && (mine || (change.billing.planId === "pro" && !paying))) {
          paidAhead = finished(sub.status) && end > Date.now() && (isPro || payment?.status === "captured");
          writes.push(write("billing/" + uid, {
            ...period, provider: text("razorpay"), subscriptionId: text(sub.id), subscriptionStatus: text(sub.status),
            planId: text(paidAhead ? "pro" : change.billing.planId),
            cancelAtPeriodEnd: bool(paidAhead || (mine && !finished(sub.status) && !!current.cancelAtPeriodEnd?.booleanValue)),
          }, billing));
        }
      }
    }
    if (valid(paymentId)) {
      const fields = { provider: text("razorpay") };
      if (payment) {
        if (uid) fields.uid = text(uid);
        if (subId(payment.subscriptionId)) fields.subscriptionId = text(payment.subscriptionId);
        if (payment.amountMinor !== null) fields.amountMinor = integer(payment.amountMinor);
        fields.currency = text(payment.currency);
        if (!paid) fields.createdAt = stamp(payment.createdAtMs || Date.now());
        if (paid?.fields?.status?.stringValue !== "refunded") fields.status = text(payment.status);
      }
      if (change.refund) fields.refundProcessed = bool(true);
      writes.push(write("payments/" + paymentId, fields, paid));
    }
    if (receipt) writes.push(write(receipt, {
      type: text(event.event), status: text(writes.length ? "processed" : "ignored"),
      provider: text("razorpay"), retries: integer(0), createdAt: now(), processedAt: now(),
    }));
    if (writes.length) await commit(writes);

    if (payment?.status === "captured" && uid && !current)
      await logServer(env, "razorpay", `Payment ${payment.id} belongs to a deleted account. Check whether to refund it.`);
    if (sub?.status === "active" && paying && !mine)
      await logServer(env, "razorpay", `Subscriptions ${current.subscriptionId?.stringValue} and ${sub.id} are both charging one account. Cancel one and refund it.`);
    if (!current) return;
    const kind = change?.mail;
    const gift = Date.parse(current.grantedProUntil?.timestampValue);
    if (paidAhead) {
      // Cancelled from a bank or UPI app, say. Cancelling in U.Do has already told them.
      if (mine && isPro && !current.cancelAtPeriodEnd?.booleanValue) await tell(uid, "cancelled", { keepUntilMs: end });
    } else if (kind && (["started", "renewed", "refunded"].includes(kind) ? !over : !late && mine && isPro)) {
      await tell(uid, kind, change.refund || {
        amountMinor: payment?.amountMinor, currency: payment?.currency, paidAtMs: payment?.createdAtMs,
        renewsAtMs: sub?.currentPeriodEndMs, paymentId: payment?.id, keepUntilMs: gift > Date.now() ? gift : null,
      });
    }
  }

  const settle = sub => apply({ event: "subscription." + sub.status, payload: { subscription: { entity: sub } } });

  // Asked right after paying, so Pro doesn't depend on Razorpay's webhook arriving.
  async function confirm(uid) {
    const pro = bill => bill?.fields?.planId?.stringValue === "pro";
    const bill = await db("/billing/" + uid);
    const id = bill?.fields?.subscriptionId?.stringValue;
    if (pro(bill) || !subId(id) || finished(bill.fields.subscriptionStatus?.stringValue)) return reply(200, { pro: pro(bill) });
    const sub = await look(id);
    if (sub?.id !== id || sub.status !== "active" || sub.notes?.uid !== uid) return reply(200, { pro: false });
    await settle(sub);
    return reply(200, { pro: pro(await db("/billing/" + uid)) });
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
      if (path === "/confirmProSubscription") return await confirm(claims.sub);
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
      from: [{ collectionId: "billing" }], limit: 7, // Seven checks of six calls each fit the free plan's 50.
      where: { compositeFilter: { op: "AND", filters: [
        field("planId", "EQUAL", text("pro")),
        field("currentPeriodEnd", "LESS_THAN", stamp(Date.now() - 4 * 86400000)),
      ] } },
      orderBy: [{ field: { fieldPath: "currentPeriodEnd" }, direction: "ASCENDING" }],
    } });
    for (const row of rows) {
      const id = row.document?.fields?.subscriptionId?.stringValue;
      if (!subId(id)) continue;
      // One that fails must not keep the rest on Pro for ever.
      try {
        let sub = await look(id);
        // Bought with a test card before the live keys went in, so nobody is paying for it.
        if (!sub && env.RAZORPAY_KEY_ID.startsWith("rzp_live_"))
          sub = { id, status: "expired", notes: { uid: row.document.name.split("/").at(-1) } };
        if (!sub) throw new Error("Unknown subscription");
        if (sub.id === id && sub.status !== "pending") await settle(sub);
      } catch { await logServer(env, "checkOverdue", `Couldn't check subscription ${id}. Look it up in Razorpay.`); }
    }
  }
  return { handle, overdue, cancelAll, createPlan };
}

export const handlePayment = (request, env, claims) => paymentService(env).handle(request, claims);
export const checkOverdue = env => paymentService(env).overdue();
