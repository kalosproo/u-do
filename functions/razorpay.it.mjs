// Razorpay webhook against the Firestore emulator:  npm run test:functions
process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test_0123456789";
process.env.RAZORPAY_KEY_ID = "rzp_test_x";
process.env.RAZORPAY_KEY_SECRET = "secret";
process.env.RESEND_API_KEY = "test-key";
process.env.EMAIL_FROM = "U.Do <hello@example.com>";
import { createHmac } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { Timestamp } from "firebase-admin/firestore";
import { db } from "./src/firebaseAdmin.js";
import { cancelAllNow, cancelProSubscription, cancelSubscriptionNow, checkOverduePro, razorpayWebhook } from "./src/billing/razorpay.js";
const out = []; const check = (n, ok, d = "") => out.push({ n, ok: !!ok, d });

const call = async (event, { secret = "whsec_test_0123456789", id = "evt_" + Math.random().toString(36).slice(2), method = "POST" } = {}) => {
  const rawBody = Buffer.from(JSON.stringify(event));
  const headers = { "x-razorpay-signature": createHmac("sha256", secret).update(rawBody).digest("hex"), "x-razorpay-event-id": id };
  const req = { method, rawBody, headers, get: (h) => headers[h.toLowerCase()], header: (h) => headers[h.toLowerCase()] };
  let status = 200; let body = "";
  await new Promise((resolve) => {
    const res = { status(s) { status = s; return res; }, send(b) { body = b; resolve(); return res; }, set() { return res; }, setHeader() {}, getHeader() {}, end() { resolve(); } };
    Promise.resolve(razorpayWebhook(req, res)).catch((e) => { body = String(e); status = 599; resolve(); });
  });
  return { status, body };
};
const sub = (event, status, uid = "u1") => ({ event, created_at: 1, payload: { subscription: { entity: { id: "sub_it", status, current_end: 1900000000, notes: { uid } } } } });
const billing = async () => (await db.collection("billing").doc("u1").get()).data() || {};

// Stands in for Resend, and keeps what it was asked to send.
const mail = []; let mailUp = true; const network = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (!String(url).startsWith("https://api.resend.com/")) return network(url, init);
  if (!mailUp) return new Response("down", { status: 503 });
  const { to, subject, text } = JSON.parse(init.body); mail.push({ to: to[0], subject, text });
  return new Response("{}");
};
for (const uid of ["u1", "u2", "u3", "u4", "u5", "u6", "late1", "late2", "late3"]) await getAuth().createUser({ uid, email: `${uid}@example.com`, emailVerified: uid !== "u5" }).catch((e) => { if (e.code !== "auth/uid-already-exists") throw e; });

await db.collection("billing").doc("u1").set({ planId: "free" });

let r = await call(sub("subscription.activated", "active"), { secret: "wrong" });
check("1. a wrongly signed request is refused", r.status === 401, r.status);
check("2. ...and changes nothing", (await billing()).planId === "free");

r = await call(sub("subscription.activated", "active"), { method: "GET" });
check("3. non-POST is refused", r.status === 405, r.status);

r = await call(sub("subscription.activated", "active"), { id: "evt_act" });
let b = await billing();
check("4. a signed activation makes the account Pro", r.status === 200 && b.planId === "pro" && b.subscriptionStatus === "active", JSON.stringify({ r, b }));
check("5. ...with the period end stored", b.currentPeriodEnd?.toMillis?.() === 1900000000 * 1000);
const s = (await db.collection("subscriptions").doc("sub_it").get()).data();
check("6. the subscription mirror is written", s?.status === "active" && s.uid === "u1" && s.provider === "razorpay", JSON.stringify(s));

const receipt = (await db.collection("webhookEvents").doc("evt_act").get()).data();
check("7. the receipt keeps type and outcome, never the payload", receipt?.status === "processed" && receipt.type === "subscription.activated" && !("payload" in receipt), JSON.stringify(receipt));

await db.collection("billing").doc("u1").set({ planId: "free" }, { merge: true });
r = await call(sub("subscription.activated", "active"), { id: "evt_act" });
check("8. a retried event is acknowledged but not applied twice", r.status === 200 && r.body === "Duplicate" && (await billing()).planId === "free", JSON.stringify(r));
check("9. ...and counted as a retry", (await db.collection("webhookEvents").doc("evt_act").get()).data()?.retries === 1);

r = await call({ event: "subscription.charged", created_at: 2, payload: { ...sub("x", "active").payload, payment: { entity: { id: "pay_it", status: "captured", amount: 9900, currency: "INR", created_at: 1760000000 } } } });
const p = (await db.collection("payments").doc("pay_it").get()).data();
check("10. a renewal records the payment in paise", p?.amountMinor === 9900 && p.status === "captured" && p.uid === "u1", JSON.stringify(p));

r = await call(sub("subscription.halted", "halted"));
b = await billing();
check("11. a halted subscription drops the account to Free", b.planId === "free" && b.subscriptionStatus === "halted", JSON.stringify(b));

r = await call({ event: "order.paid", payload: {} }, { id: "evt_other" });
check("12. events the app doesn't use are acknowledged as ignored", r.status === 200 && (await db.collection("webhookEvents").doc("evt_other").get()).data()?.status === "ignored");

const acts = (await db.collection("activityEvents").where("uid", "==", "u1").get()).docs.map((d) => d.data().type).sort();
check("13. pro_started and pro_ended land in the activity feed", acts.includes("pro_started") && acts.includes("pro_ended"), JSON.stringify(acts));

// Someone who resubscribed: the old subscription's end arrives after the new one's start.
const other = (id, event, status, current_end = 1900000000) => ({ event, created_at: 3, payload: { subscription: { entity: { id, status, current_end, notes: { uid: "u2" } } } } });
const OVER = Math.floor(Date.now() / 1000) - 60;
const u2 = async () => (await db.collection("billing").doc("u2").get()).data() || {};
await db.collection("billing").doc("u2").set({ planId: "free" });
await call(other("sub_new", "subscription.activated", "active"));
await call(other("sub_old", "subscription.cancelled", "cancelled"));
b = await u2();
check("13a. an old subscription ending leaves the one being paid for alone", b.planId === "pro" && b.subscriptionId === "sub_new", JSON.stringify(b));
await call(other("sub_new", "subscription.cancelled", "cancelled", OVER));
check("13b. ...and that one ending still ends Pro", (await u2()).planId === "free", JSON.stringify(await u2()));

// The emails, over one subscription's life.
const life = (event, status, extra = {}, more = {}) => ({ event, created_at: 4, payload: { subscription: { entity: { id: "sub_life", status, current_end: 1900000000, notes: { uid: "u3" }, ...extra } }, ...more } });
const pay = (id) => ({ payment: { entity: { id, status: "captured", amount: 9900, currency: "INR", created_at: 1897000000 } } });
const last = () => mail.at(-1) || {};
await db.collection("billing").doc("u3").set({ planId: "free" });
mail.length = 0;
await call(life("subscription.activated", "active"));
check("13c. being activated sends nothing by itself", mail.length === 0, JSON.stringify(mail));
await call(life("subscription.charged", "active", { paid_count: 1 }, pay("pay_l1")), { id: "evt_l1" });
check("13d. the first payment welcomes them to Pro, with the receipt", mail.length === 1 && last().to === "u3@example.com" && last().subject === "You're on U.Do Pro" && /₹99\.00/.test(last().text) && /pay_l1/.test(last().text), JSON.stringify(mail));
await call(life("subscription.charged", "active", { paid_count: 1 }, pay("pay_l1")), { id: "evt_l1" });
check("13e. ...once, however often Razorpay repeats itself", mail.length === 1, mail.length);
await call(life("subscription.charged", "active", { paid_count: 2 }, pay("pay_l2")));
check("13f. a renewal sends a receipt", mail.length === 2 && last().subject === "Your U.Do Pro receipt", JSON.stringify(last()));
await call({ event: "payment.captured", created_at: 5, payload: { payment: { entity: { ...pay("pay_l2").payment.entity, notes: [] } } } });
check("13g. a later event that doesn't say whose payment it was doesn't wipe the name", (await db.collection("payments").doc("pay_l2").get()).data()?.uid === "u3" && mail.length === 2);
await call(life("subscription.pending", "pending"));
const u3 = async () => (await db.collection("billing").doc("u3").get()).data() || {};
check("13h. a failed renewal says so and leaves Pro on while it's retried", mail.length === 3 && /didn't go through/.test(last().subject) && (await u3()).planId === "pro", JSON.stringify(last()));
await call({ event: "refund.processed", created_at: 6, payload: { refund: { entity: { id: "rfnd_1", payment_id: "pay_l2", amount: 9900, currency: "INR" } }, payment: { entity: { ...pay("pay_l2").payment.entity, status: "refunded" } } } });
check("13i. a refund finds its owner through the payment, and marks it refunded", mail.length === 4 && /refund/.test(last().subject) && last().to === "u3@example.com" && (await db.collection("payments").doc("pay_l2").get()).data()?.status === "refunded", JSON.stringify(last()));

const plain = globalThis.fetch;
globalThis.fetch = async (url, init) => (String(url).startsWith("https://api.razorpay.com/") ? new Response("{}") : plain(url, init));
await cancelProSubscription.run({ auth: { uid: "u3", token: {} }, data: {} });
globalThis.fetch = plain;
check("13j. cancelling says until when they keep Pro", mail.length === 5 && /cancelled/.test(last().subject) && /Pro until: 1[78] March 2030/.test(last().text), JSON.stringify(last()));
mailUp = false;
r = await call(life("subscription.halted", "halted"));
check("13k. the sender being down never undoes what Razorpay said", r.status === 200 && (await u3()).planId === "free" && mail.length === 5, JSON.stringify(r));
mailUp = true;
await call(life("subscription.cancelled", "cancelled", { current_end: OVER }));
check("13l. someone already without Pro isn't told it ended", mail.length === 5, JSON.stringify(last()));
await db.collection("billing").doc("u3").update({ planId: "pro", subscriptionStatus: "active" });
await call(life("subscription.cancelled", "cancelled", { current_end: OVER }));
check("13m. ...and someone who still had it is", mail.length === 6 && /ended/.test(last().subject), JSON.stringify(last()));

// Deleting an account cancels its subscription; Razorpay says so after, or during.
await call({ ...life("subscription.cancelled", "cancelled", { id: "sub_gone", notes: { uid: "gone" } }) });
await call({ ...life("subscription.cancelled", "cancelled", { id: "sub_going", notes: { uid: "u4" } }) });
check("13n. news about a deleted account brings no billing record back, and no email", !(await db.collection("billing").doc("gone").get()).exists && !(await db.collection("billing").doc("u4").get()).exists && mail.length === 6);
await call({ ...life("subscription.activated", "active", { id: "sub_u4", notes: { uid: "u4" } }) });
check("13o. ...but someone paying without a record still gets Pro", (await db.collection("billing").doc("u4").get()).data()?.planId === "pro");

// Whose address, how much time is left, and news out of order.
const about = (uid, id) => (event, status, extra = {}, more = {}) => ({ event, created_at: 7, payload: { subscription: { entity: { id, status, current_end: 1900000000, notes: { uid }, ...extra } }, ...more } });
const plan = async (uid) => (await db.collection("billing").doc(uid).get()).data() || {};
const errors = async () => (await db.collection("errorLogs").get()).docs.map((d) => d.data().message).join("\n");
mail.length = 0;
const five = about("u5", "sub_five");
await call(five("subscription.charged", "active", { paid_count: 1 }, pay("pay_f1")));
check("13p. an unconfirmed address gets Pro but isn't sent what was paid", (await plan("u5")).planId === "pro" && mail.length === 0, JSON.stringify(mail));

const six = about("u6", "sub_six");
await call(six("subscription.charged", "active", { paid_count: 1 }, pay("pay_s1")));
await call(six("subscription.cancelled", "cancelled"));
b = await plan("u6");
check("13q. cancelled from their bank: they keep the time they paid for", b.planId === "pro" && b.cancelAtPeriodEnd === true && b.subscriptionStatus === "cancelled", JSON.stringify(b));
check("13r. ...and are told until when, once", mail.length === 2 && /Pro until: 1[78] March 2030/.test(last().text), JSON.stringify(last()));
await call(six("subscription.cancelled", "cancelled"));
await call(six("subscription.cancelled", "cancelled", { current_end: OVER }));
check("13s. ...until it's over", mail.length === 3 && /has ended/.test(last().subject) && (await plan("u6")).planId === "free", JSON.stringify(last()));
await call(six("subscription.charged", "active", { paid_count: 1, current_end: OVER }, pay("pay_s1")));
check("13t. older news arriving late doesn't bring it back", mail.length === 3 && (await plan("u6")).planId === "free" && (await db.collection("subscriptions").doc("sub_six").get()).data().status === "cancelled", JSON.stringify(await plan("u6")));

await db.collection("billing").doc("u6").set({ planId: "pro", subscriptionStatus: "active", subscriptionId: "sub_gift", grantedProUntil: Timestamp.fromMillis(1900000000 * 1000) });
await call(about("u6", "sub_gift")("subscription.halted", "halted"));
check("13u. someone who was also given Pro hears that they still have it", mail.length === 4 && /You still have Pro until: 1[78] March 2030/.test(last().text), JSON.stringify(last()));

await db.collection("billing").doc("u2").set({ planId: "pro", subscriptionStatus: "active", subscriptionId: "sub_a" });
await call(other("sub_b", "subscription.activated", "active"));
check("13v. two subscriptions charging one account are reported", /sub_a and sub_b are both charging/.test(await errors()), await errors());
await call(about("gone", "sub_gone2")("subscription.charged", "active", { paid_count: 3 }, pay("pay_gone")));
check("13w. so is a payment from a deleted account", /pay_gone belongs to a deleted account/.test(await errors()), await errors());

// Razorpay's own answers, for what follows.
const asked = []; const says = {};
globalThis.fetch = async (url, init) => {
  if (!String(url).startsWith("https://api.razorpay.com/")) return plain(url, init);
  const [, id, action] = /subscriptions\/([^/]+)(\/cancel)?/.exec(url);
  asked.push({ id, body: init.body && JSON.parse(init.body) });
  const known = says[id];
  if (action) return known?.refuses ? new Response("{}", { status: 400 }) : new Response("{}");
  return known ? new Response(JSON.stringify({ id, ...known })) : new Response("{}", { status: 400 });
};
await db.collection("billing").doc("u6").set({ planId: "pro", subscriptionStatus: "active", subscriptionId: "sub_retry", currentPeriodEnd: Timestamp.fromMillis(Date.now() - 86400_000) });
mail.length = 0;
await cancelProSubscription.run({ auth: { uid: "u6", token: {} }, data: {} });
check("13x. cancelling while a renewal is being retried stops it now, not after another charge", asked.length === 1 && asked[0].body.cancel_at_cycle_end === 0 && mail.length === 0, JSON.stringify({ asked, mail }));

const weekAgo = Timestamp.fromMillis(Date.now() - 7 * 86400_000);
for (const uid of ["late1", "late2", "late3"]) await db.collection("billing").doc(uid).set({ planId: "pro", subscriptionStatus: "active", subscriptionId: `sub_${uid}`, currentPeriodEnd: weekAgo });
says.sub_late1 = { status: "cancelled", current_end: OVER, notes: { uid: "late1" } };
says.sub_late2 = { status: "active", current_end: 1900000000, notes: { uid: "late2" } };
says.sub_late3 = { status: "pending", current_end: OVER, notes: { uid: "late3" } };
await checkOverduePro.run({});
const [l1, l2, l3] = await Promise.all(["late1", "late2", "late3"].map(plan));
check("13y. the daily check ends Pro for whoever Razorpay says is finished", l1.planId === "free" && mail.length === 1 && last().to === "late1@example.com", JSON.stringify({ l1, mail }));
check("13z. ...and never cuts off someone who did pay, or is still being retried", l2.planId === "pro" && l2.currentPeriodEnd.toMillis() === 1900000000 * 1000 && l3.planId === "pro", JSON.stringify({ l2, l3 }));

asked.length = 0;
await db.collection("subscriptions").doc("sub_unfinished").set({ uid: "u6", status: "pending" });
await db.collection("subscriptions").doc("sub_second").set({ uid: "u6", status: "active" });
says.sub_unfinished = { status: "created", refuses: true };
check("14a. deleting an account stops every subscription it has, unfinished checkouts too", (await cancelAllNow("u6")) === true && ["sub_retry", "sub_second", "sub_unfinished"].every((id) => asked.some((a) => a.id === id && a.body)) && !asked.some((a) => a.id === "sub_six"), JSON.stringify(asked));
says.sub_second = { status: "active", refuses: true };
check("14b. ...and doesn't go ahead if Razorpay refuses and one can still charge", await cancelAllNow("u6").then(() => false, () => true));
globalThis.fetch = plain;

process.env.RAZORPAY_WEBHOOK_SECRET = "none";
r = await call(sub("subscription.activated", "active"), { secret: "none" });
check("14. a placeholder webhook secret accepts nothing, even correctly signed", r.status === 401, r.status);
process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test_0123456789";

// Razorpay itself is faked here: only the request the cancel makes is checked.
const realFetch = globalThis.fetch; const sent = [];
const fakeFetch = (status) => async (url, init) => { sent.push({ url, body: init.body && JSON.parse(init.body) }); return new Response(JSON.stringify(status === 200 ? {} : { error: { description: "x" } }), { status }); };
globalThis.fetch = fakeFetch(200);
const cancelled = await cancelSubscriptionNow({ subscriptionId: "sub_live", subscriptionStatus: "active" });
check("15. deleting an account cancels a live subscription immediately", cancelled && sent[0]?.url.endsWith("/subscriptions/sub_live/cancel") && sent[0].body.cancel_at_cycle_end === 0, JSON.stringify(sent));
sent.length = 0;
check("16. ...and leaves an already-ended one alone", (await cancelSubscriptionNow({ subscriptionId: "sub_old", subscriptionStatus: "cancelled" })) === false && sent.length === 0);
globalThis.fetch = fakeFetch(400);
check("17. Razorpay saying it's already cancelled counts as done", (await cancelSubscriptionNow({ subscriptionId: "sub_x", subscriptionStatus: "active" })) === true);
globalThis.fetch = fakeFetch(500);
let blocked = false;
try { await cancelSubscriptionNow({ subscriptionId: "sub_x", subscriptionStatus: "active" }); } catch { blocked = true; }
check("18. a Razorpay outage stops the deletion rather than leaving a card being charged", blocked);
globalThis.fetch = realFetch;

for (const x of out) console.log(`${x.ok ? "  PASS" : "  FAIL"}  ${x.n}${!x.ok && x.d ? "\n        " + x.d : ""}`);
console.log(`\n${out.filter((x) => x.ok).length} passed, ${out.filter((x) => !x.ok).length} failed`);
process.exit(out.every((x) => x.ok) ? 0 : 1);
