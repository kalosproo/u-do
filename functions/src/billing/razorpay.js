import { getAuth } from "firebase-admin/auth";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { defineSecret } from "firebase-functions/params";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";

import { db } from "../firebaseAdmin.js";
import { logServerError } from "../errors/report.js";
import { composeBillingEmail } from "../email/billingCore.js";
import { deliverable, notify, RESEND_API_KEY } from "../email/send.js";
import { recordActivity } from "../usage/track.js";
import { PLAN_IDS } from "../schema/plans.js";
import { interpret, verifySignature } from "./razorpayCore.js";

/**
 * Pro subscriptions through Razorpay.
 *
 * Off until it is configured. Selling Pro needs the three secrets below and a
 * price, which an owner sets on the admin console's Plans screen. Missing
 * either, the app does not offer Pro and these functions refuse — nothing can
 * be charged by accident.
 *
 * The browser never decides who is Pro. Checkout only collects the payment;
 * the account becomes Pro when Razorpay's signed webhook says the
 * subscription is active, and that is the only thing that writes the plan.
 */

export const KEY_ID = defineSecret("RAZORPAY_KEY_ID");
export const KEY_SECRET = defineSecret("RAZORPAY_KEY_SECRET");
const WEBHOOK_SECRET = defineSecret("RAZORPAY_WEBHOOK_SECRET");

const API = "https://api.razorpay.com/v1";

const razorpay = async (path, body) => {
  const auth = Buffer.from(`${KEY_ID.value()}:${KEY_SECRET.value()}`).toString("base64");
  const response = await fetch(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // Razorpay's own message stays in the server log, never in the browser.
    throw Object.assign(new Error(`Razorpay ${path} ${response.status}: ${data?.error?.description || "failed"}`), { status: response.status });
  }
  return data;
};

/** Subscriptions that can still charge someone. */
const LIVE = new Set(["pending", "active", "halted"]);

/** Razorpay's own names for the ones with a card or UPI mandate behind them. */
const CAN_CHARGE = new Set(["authenticated", "active", "pending", "halted", "paused"]);

/** Nothing brings a subscription back from these. */
const FINISHED = new Set(["cancelled", "expired"]);

/**
 * Stops a subscription now, not at the end of the period. Razorpay answers 400
 * for one that is already finished, which is the outcome wanted, but also for
 * other things, so then it is asked whether this one could still charge.
 */
export const cancelSubscriptionNow = async (billing) => {
  if (!billing?.subscriptionId || !LIVE.has(billing.subscriptionStatus || "pending")) return false;
  const path = `/subscriptions/${encodeURIComponent(billing.subscriptionId)}`;
  try {
    await razorpay(`${path}/cancel`, { cancel_at_cycle_end: 0 });
  } catch (error) {
    if (error.status !== 400) throw error;
    // A second 400 means Razorpay doesn't know the subscription at all.
    const now = await razorpay(path).catch((unknown) => {
      if (unknown.status !== 400) throw unknown;
    });
    if (CAN_CHARGE.has(now?.status)) throw error;
  }
  return true;
};

/**
 * Stops everything that could still charge this account, unfinished checkouts
 * included. Deleting or blocking an account calls this first: someone who can't
 * get in must not keep paying.
 */
export const cancelAllNow = async (uid) => {
  const [billing, rows] = await Promise.all([
    db.collection("billing").doc(uid).get(),
    db.collection("subscriptions").where("uid", "==", uid).get(),
  ]);
  const { subscriptionId, subscriptionStatus } = billing.data() || {};
  const all = new Map(rows.docs.map((row) => [row.id, row.data().status]));
  if (subscriptionId && !LIVE.has(all.get(subscriptionId))) all.set(subscriptionId, subscriptionStatus);
  const done = await Promise.all([...all].map(([id, status]) => cancelSubscriptionNow({ subscriptionId: id, subscriptionStatus: status })));
  return done.some(Boolean);
};

export const hasRazorpayKeys = () => KEY_ID.value().startsWith("rzp_") && Boolean(KEY_SECRET.value());

/**
 * Creates the Razorpay plan a price is charged through. Razorpay charges what
 * its own plan says, so the plan is always made from the price the app shows
 * and the two can never disagree. A Razorpay plan can't be edited: a new price
 * is a new plan, and people already subscribed stay on the old one.
 */
export const createRazorpayPlan = async (priceMinor) =>
  (await razorpay("/plans", {
    period: "monthly",
    interval: 1,
    item: { name: "U.Do Pro", amount: priceMinor, currency: "INR" },
  })).id;

const proOnSale = async () => {
  const pro = (await db.collection("planLimits").doc(PLAN_IDS.PRO).get()).data() || {};
  const ready = typeof pro.priceMinor === "number" && pro.priceMinor > 0 && typeof pro.razorpayPlanId === "string" && pro.razorpayPlanId && pro.seller;
  return ready ? pro : null;
};

/** Starts a Pro subscription and hands the browser what Checkout needs. */
export const createProSubscription = onCall({ secrets: [KEY_ID, KEY_SECRET] }, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const uid = request.auth.uid;

  const pro = await proOnSale();
  if (!pro || !KEY_ID.value() || !KEY_SECRET.value()) {
    throw new HttpsError("failed-precondition", "Pro isn't available yet.");
  }

  // Nobody is charged without having agreed to this exact price, every month.
  const { agreed, priceMinor, termsVersion } = request.data || {};
  if (agreed !== true || priceMinor !== pro.priceMinor) {
    throw new HttpsError("failed-precondition", "Reload the page, check the price, and agree to it first.");
  }

  const billing = (await db.collection("billing").doc(uid).get()).data() || {};
  if (billing.planId === PLAN_IDS.PRO && billing.subscriptionStatus === "active") {
    throw new HttpsError("already-exists", "You're already on Pro.");
  }

  try {
    const sub = await razorpay("/subscriptions", {
      plan_id: pro.razorpayPlanId,
      total_count: 120,
      customer_notify: 1,
      // The webhook finds the account through this, and only this.
      notes: { uid },
    });

    await db.collection("subscriptions").doc(sub.id).set({
      uid,
      status: "pending",
      provider: "razorpay",
      planId: PLAN_IDS.PRO,
      // Proof of what they agreed to, and when: createdAt.
      agreed: { priceMinor, termsVersion: Number.isSafeInteger(termsVersion) ? termsVersion : null },
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { subscriptionId: sub.id, keyId: KEY_ID.value(), priceMinor: pro.priceMinor, currency: pro.currency || "INR" };
  } catch (error) {
    await logServerError("createProSubscription", error);
    throw new HttpsError("unavailable", "Couldn't start checkout. Try again in a moment.");
  }
});

/** The account, or null once it has been deleted. */
const accountOf = (uid) => getAuth().getUser(uid).catch((error) => {
  if (error?.code === "auth/user-not-found") return null;
  throw error;
});

/** Only to an address its owner has confirmed: these say what someone paid. */
const tell = async (account, kind, data) => {
  if (deliverable(account)) await notify(account.email, composeBillingEmail(kind, data));
};

/**
 * Cancels at the end of the paid period: Pro until then, Free after. While a
 * failed renewal is being retried that period is already over, so it ends now,
 * or the retry could still charge them.
 */
export const cancelAtPeriodEnd = async (uid) => {
  const billing = (await db.collection("billing").doc(uid).get()).data() || {};
  if (!billing.subscriptionId) throw new HttpsError("failed-precondition", "There's no subscription to cancel.");
  const endMs = billing.currentPeriodEnd?.toMillis();
  const over = endMs < Date.now();

  try {
    await razorpay(`/subscriptions/${encodeURIComponent(billing.subscriptionId)}/cancel`, { cancel_at_cycle_end: over ? 0 : 1 });
    await db.collection("billing").doc(uid).set(
      { cancelAtPeriodEnd: true, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  } catch (error) {
    await logServerError("cancelProSubscription", error);
    throw new HttpsError("unavailable", "Couldn't cancel right now. Try again in a moment.");
  }

  // One that ends now is told so when Razorpay confirms it.
  if (!over) await tell(await accountOf(uid).catch(() => null), "cancelled", { keepUntilMs: endMs });
  return { ok: true };
};

export const cancelProSubscription = onCall({ secrets: [KEY_ID, KEY_SECRET, RESEND_API_KEY] }, (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  return cancelAtPeriodEnd(request.auth.uid);
});

/**
 * Applies one verified webhook event. Exported for tests; the HTTP wrapper
 * below does the signature check and the idempotency record.
 */
export const applyEvent = async (event) => {
  const change = interpret(event);
  if (!change) return "ignored";
  const { subscription, payment } = change;

  // Razorpay doesn't always say whose payment it was, but the row from the first time it did still does.
  const paymentId = payment?.id || change.refund?.paymentId;
  const uid = change.uid || (paymentId && (await db.collection("payments").doc(paymentId).get()).data()?.uid) || null;
  // Deleting an account cancels its subscription, and that news arrives once
  // the account is gone. It must not bring a billing record back.
  const account = uid ? await accountOf(uid) : null;
  const current = account ? (await db.collection("billing").doc(uid).get()).data() : null;
  const hasIt = current?.planId === PLAN_IDS.PRO && current.subscriptionId === subscription?.id;

  // Events arrive in any order. A finished subscription stays finished,
  // whatever older news about it turns up afterwards.
  const before = subscription ? (await db.collection("subscriptions").doc(subscription.id).get()).data() : null;
  const late = FINISHED.has(before?.status) && !FINISHED.has(subscription.status);
  if (late) {
    subscription.status = before.status;
    if (change.billing) Object.assign(change.billing, { planId: PLAN_IDS.FREE, subscriptionStatus: before.status });
  }

  // However it was cancelled, they keep Pro for the time they have paid for.
  // checkOverduePro ends it.
  const endMs = subscription?.currentPeriodEndMs || current?.currentPeriodEnd?.toMillis() || 0;
  const paidAhead = FINISHED.has(subscription?.status) && endMs > Date.now() && (hasIt || payment?.status === "captured");
  if (paidAhead && change.billing) change.billing.planId = PLAN_IDS.PRO;

  const batch = db.batch();

  if (subscription) {
    const { id, currentPeriodEndMs, ...rest } = subscription;
    batch.set(
      db.collection("subscriptions").doc(id),
      {
        ...rest,
        currentPeriodEnd: currentPeriodEndMs ? Timestamp.fromMillis(currentPeriodEndMs) : null,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  // Someone who paid again can still get the end of an older subscription
  // afterwards. That must not take away the one they are paying for now.
  const stale =
    (FINISHED.has(subscription?.status) || change.billing?.planId !== PLAN_IDS.PRO) &&
    current?.subscriptionStatus === "active" &&
    current.subscriptionId !== change.billing?.subscriptionId;

  // No record and nothing being paid for means a deletion is under way.
  if (change.billing && account && !stale && (current || change.billing.planId === PLAN_IDS.PRO)) {
    batch.set(
      db.collection("billing").doc(uid),
      {
        ...change.billing,
        provider: "razorpay",
        currentPeriodEnd: endMs ? Timestamp.fromMillis(endMs) : null,
        cancelAtPeriodEnd: paidAhead ? true : change.billing.planId === PLAN_IDS.PRO ? FieldValue.delete() : false,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  if (payment?.id) {
    const { id, createdAtMs, ...rest } = payment;
    batch.set(
      db.collection("payments").doc(id),
      {
        // A blank must not wipe what an earlier event knew.
        ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== null)),
        createdAt: createdAtMs ? Timestamp.fromMillis(createdAtMs) : FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  await batch.commit();

  if (uid && !account && payment?.status === "captured") {
    await logServerError("razorpayWebhook", new Error(`Payment ${payment.id} belongs to a deleted account. Check whether to refund it.`));
  }
  if (subscription?.status === "active" && current?.subscriptionStatus === "active" && current.subscriptionId !== subscription.id) {
    await logServerError("razorpayWebhook", new Error(`Subscriptions ${current.subscriptionId} and ${subscription.id} are both charging one account. Cancel one and refund it.`));
  }
  if (change.activity && account && !stale && !late && !paidAhead) await recordActivity(change.activity, uid).catch(() => {});

  const giftMs = current?.grantedProUntil?.toMillis() || 0;
  const keepUntilMs = giftMs > Date.now() ? giftMs : null;
  if (paidAhead) {
    // Cancelled from a bank or UPI app, say. Cancelling in U.Do has already told them.
    if (hasIt && !current.cancelAtPeriodEnd) await tell(account, "cancelled", { keepUntilMs: endMs });
  } else if (change.mail && !late && (hasIt || !["retrying", "stopped", "ended"].includes(change.mail))) {
    await tell(account, change.mail, change.refund || {
      amountMinor: payment?.amountMinor,
      currency: payment?.currency,
      paidAtMs: payment?.createdAtMs,
      renewsAtMs: subscription?.currentPeriodEndMs,
      paymentId: payment?.id,
      keepUntilMs,
    });
  }
  return "applied";
};

/** Razorpay retries a failed renewal for about three days before it gives up. */
const OVERDUE_MS = 4 * 86_400_000;

/**
 * Asks Razorpay about everyone on Pro whose paid time is well over. Ends Pro
 * for the ones who cancelled, and catches any webhook that never arrived, in
 * either direction: someone who did pay is moved on, not cut off.
 */
export const checkOverduePro = onSchedule(
  { schedule: "every 24 hours", timeZone: "Asia/Kolkata", secrets: [KEY_ID, KEY_SECRET, RESEND_API_KEY] },
  async () => {
    if (!hasRazorpayKeys()) return;
    // shortcut: 300 accounts a day, soonest first; page through them if more are ever overdue at once.
    const overdue = await db.collection("billing")
      .where("planId", "==", PLAN_IDS.PRO)
      .where("currentPeriodEnd", "<", Timestamp.fromMillis(Date.now() - OVERDUE_MS))
      .orderBy("currentPeriodEnd").limit(300).get();

    for (const row of overdue.docs) {
      try {
        const sub = await razorpay(`/subscriptions/${encodeURIComponent(row.data().subscriptionId)}`);
        // Still being retried: they have been told once already.
        if (sub.status !== "pending") await applyEvent({ event: `subscription.${sub.status}`, payload: { subscription: { entity: sub } } });
      } catch (error) {
        await logServerError("checkOverduePro", error);
      }
    }
  },
);

/**
 * Razorpay's webhook endpoint.
 *
 * Verified before anything is read: an unsigned or wrongly signed request is
 * refused without touching the database. Each event id is recorded once in
 * webhookEvents, so Razorpay's retries are acknowledged without being applied
 * twice. The receipt keeps the event's id, type and outcome — never the
 * payload.
 */
export const razorpayWebhook = onRequest({ secrets: [WEBHOOK_SECRET, RESEND_API_KEY] }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).send("Method not allowed");
    return;
  }

  // A placeholder secret (set so the functions deploy before Pro is sold) is
  // no secret at all, so nothing is accepted until a real one is in place.
  const secret = WEBHOOK_SECRET.value();
  if (!secret || secret.length < 16 || !verifySignature(req.rawBody, req.get("x-razorpay-signature"), secret)) {
    res.status(401).send("Bad signature");
    return;
  }

  let event;
  try {
    event = JSON.parse(req.rawBody.toString("utf8"));
  } catch {
    res.status(400).send("Bad body");
    return;
  }

  const eventId = req.get("x-razorpay-event-id") || `${event.event}_${event.created_at}`;
  const receipt = db.collection("webhookEvents").doc(eventId.replace(/[/]/g, "_"));

  try {
    await receipt.create({ type: event.event || "unknown", status: "received", provider: "razorpay", retries: 0, createdAt: FieldValue.serverTimestamp() });
  } catch (error) {
    if (error?.code === 6) {
      // Seen before. Acknowledge so Razorpay stops retrying; do not re-apply.
      await receipt.update({ retries: FieldValue.increment(1) }).catch(() => {});
      res.status(200).send("Duplicate");
      return;
    }
    throw error;
  }

  try {
    const outcome = await applyEvent(event);
    await receipt.update({ status: outcome === "applied" ? "processed" : "ignored", processedAt: FieldValue.serverTimestamp() });
    res.status(200).send("OK");
  } catch (error) {
    await receipt.update({ status: "failed" }).catch(() => {});
    await logServerError("razorpayWebhook", error);
    // A 500 makes Razorpay retry, which is what a transient failure needs —
    // so the receipt is removed and the retry gets a fresh attempt.
    await receipt.delete().catch(() => {});
    res.status(500).send("Retry");
  }
});
