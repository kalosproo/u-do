// What an admin can change, against the emulators:  npm run test:functions
process.env.RAZORPAY_KEY_ID = "none"; process.env.RAZORPAY_KEY_SECRET = "none";
import { getAuth } from "firebase-admin/auth";
import { db } from "./src/firebaseAdmin.js";
import { requirePlanRoom } from "./src/ai/assistant.js";
import { cancelUserSubscription, setUserDisabled, setUserPlan } from "./src/admin/accounts.js";
import { seedPlanLimits, updatePlans } from "./src/admin/billing.js";
import { getAdminIdentity, setAdminClaim } from "./src/admin/claims.js";
import { createProSubscription } from "./src/billing/razorpay.js";
import { getAdminUserDetail } from "./src/admin/users.js";
import { isPro } from "./src/schema/plans.js";
import { monthKeyFor } from "./src/usage/counters.js";
const out = []; const check = (n, ok, d = "") => out.push({ n, ok: !!ok, d: typeof d === "string" ? d : JSON.stringify(d) });

const as = (uid, role, codeUsed = true) => (fn, data = {}) =>
  fn.run({ auth: { uid, token: { email: `${uid}@example.com`, firebase: { sign_in_second_factor: codeUsed ? "totp" : undefined }, ...(role ? { admin: true, adminRole: role } : {}) } }, data, rawRequest: { headers: {} } })
    .then((value) => ({ value }), (error) => ({ error: error.code || String(error), message: error.message }));
const owner = as("owner1", "owner"), admin = as("admin1", "admin"), support = as("support1", "support"), nobody = as("someone");
const plan = async (id) => (await db.collection("planLimits").doc(id).get()).data() || {};
const billing = async (uid) => (await db.collection("billing").doc(uid).get()).data() || {};
const limits = { tasksActive: 50, habits: 5, financeEntriesPerMonth: 30, plannerEventsPerMonth: null, aiRequestsPerMonth: 2 };
const seller = { legalName: "Test Seller", address: "1 Test Road, Testpur 500001", phone: "+91 90000 00000", email: "help@example.com", grievanceOfficer: "Test Officer", auditedOn: "2026-12-25", gstin: "" };

// Razorpay is faked: only what is sent to it is checked.
const realFetch = globalThis.fetch; const sent = []; let status = 200;
globalThis.fetch = async (url, init) => {
  if (!String(url).includes("razorpay.com")) return realFetch(url, init);
  sent.push({ path: new URL(url).pathname, body: JSON.parse(init.body) });
  return new Response(JSON.stringify(status === 200 ? { id: `plan_${sent.length}` } : { error: { description: "x" } }), { status });
};

await owner(seedPlanLimits);
let r = await owner(updatePlans, { seller, priceMinor: 9900, limits });
check("1. no price without Razorpay keys", r.error === "failed-precondition" && (await plan("pro")).priceMinor === null, r);
for (const [name, fn] of Object.entries({ updatePlans, getAdminUserDetail, setAdminClaim, getAdminIdentity })) {
  r = await as("owner1", "owner", false)(fn, { targetUid: "x", uid: "x" });
  check(`1b. an owner who signed in without an authenticator code can't use ${name}`, r.error === "permission-denied" && /authenticator/.test(r.message), r);
}
r = await owner(getAdminIdentity);
check("1c. ...and with one, can", r.value?.role === "owner", r);
r = await owner(updatePlans, { seller, priceMinor: null, enforced: true, limits });
check("2. limits can't be turned on while there is nothing to upgrade to", r.error === "failed-precondition" && !(await plan("free")).enforced, r);

process.env.RAZORPAY_KEY_ID = "rzp_test_abc"; process.env.RAZORPAY_KEY_SECRET = "s3cret";
for (const [who, call] of [["an admin", admin], ["support", support], ["a customer", nobody]]) {
  r = await call(updatePlans, { seller, priceMinor: 100, limits });
  check(`3. ${who} can't change plans`, r.error === "permission-denied" && sent.length === 0, r);
}
for (const [what, bad] of [["nothing", undefined], ...Object.keys(seller).filter((field) => field !== "gstin").map((field) => [`no ${field}`, { ...seller, [field]: " " }]), ["a phone that isn't one", { ...seller, phone: "call me" }], ["an email that isn't one", { ...seller, email: "help" }]]) {
  r = await owner(updatePlans, { priceMinor: 9900, limits, seller: bad });
  check(`3b. no sale with ${what} filled in about the seller`, r.error === "failed-precondition" && sent.length === 0, r);
}
r = await owner(updatePlans, { seller, priceMinor: 9900, enforced: true, limits });
let pro = await plan("pro"); let free = await plan("free");
check("4. a price creates the matching monthly Razorpay plan", sent.length === 1 && sent[0].path === "/v1/plans" && sent[0].body.period === "monthly" && sent[0].body.item.amount === 9900 && sent[0].body.item.currency === "INR", sent);
check("5. ...and both are saved together, marked as test mode", pro.priceMinor === 9900 && pro.razorpayPlanId === "plan_1" && pro.testMode === true && r.value?.testMode === true, pro);
check("6. limits and the switch are saved, friends never limited", free.enforced === true && free.limits.habits === 5 && free.limits.plannerEventsPerMonth === null && free.limits.friends === null, free);
await owner(updatePlans, { seller, priceMinor: 9900, enforced: true, limits: { ...limits, habits: 7 } });
check("7. changing only a limit doesn't make another Razorpay plan", sent.length === 1 && (await plan("free")).limits.habits === 7);
process.env.RAZORPAY_KEY_ID = "rzp_live_abc";
await owner(updatePlans, { seller, priceMinor: 9900, enforced: true, limits });
pro = await plan("pro");
check("8. going live makes a new plan under the live keys", sent.length === 2 && pro.razorpayPlanId === "plan_2" && pro.testMode === false, pro);
status = 500;
r = await owner(updatePlans, { seller, priceMinor: 19900, enforced: true, limits });
check("9. if Razorpay fails, nothing changes", r.error === "unavailable" && (await plan("pro")).priceMinor === 9900, r);
status = 200;
for (const bad of [{ priceMinor: 50 }, { priceMinor: 99.5 }, { priceMinor: "9900" }, { priceMinor: 9900, limits: { ...limits, habits: -1 } }, { priceMinor: 9900, limits: {} }]) {
  r = await owner(updatePlans, { seller, limits, ...bad });
  check(`10. refuses ${JSON.stringify(bad)}`, r.error === "invalid-argument", r);
}
await owner(seedPlanLimits);
free = await plan("free"); pro = await plan("pro");
check("11b. ...and who sells it", pro.seller?.legalName === "Test Seller" && pro.seller.grievanceOfficer === "Test Officer", pro);
const before = sent.length;
for (const [what, data] of [["no agreement", undefined], ["the box unticked", { agreed: false, priceMinor: 9900 }], ["an old price", { agreed: true, priceMinor: 4900 }]]) {
  r = await nobody(createProSubscription, data);
  check(`11c. checkout refuses ${what}`, r.error === "failed-precondition" && sent.length === before, r);
}
r = await nobody(createProSubscription, { agreed: true, priceMinor: 9900, termsVersion: 2 });
const agreedTo = (await db.collection("subscriptions").doc(String(r.value?.subscriptionId)).get()).data();
check("11d. agreeing starts checkout, and keeps what was agreed and when", agreedTo?.agreed?.priceMinor === 9900 && agreedTo.agreed.termsVersion === 2 && agreedTo.uid === "someone" && agreedTo.createdAt, { r, agreedTo });
check("11. publishing the plan table again keeps what was set", free.enforced === true && free.limits.aiRequestsPerMonth === 2 && pro.priceMinor === 9900 && pro.razorpayPlanId === "plan_2", { free, pro });

const auth = getAuth();
for (const uid of ["cust1", "admin2"]) {
  await auth.createUser({ uid, email: `${uid}@example.com` });
  await db.collection("billing").doc(uid).set({ planId: "free", subscriptionStatus: null, grantedProUntil: null });
}
await auth.setCustomUserClaims("admin2", { admin: true, adminRole: "admin" });
await db.collection("usageCounters").doc("cust1").set({ aiMonthKey: monthKeyFor(), counters: { aiRequestsPerMonth: 2 } });

const ask = () => requirePlanRoom("cust1").then(() => null, (error) => error);
let stop = await ask();
check("12. the assistant stops at Free's monthly limit and says so", stop?.code === "resource-exhausted" && stop.details?.limit === "aiRequestsPerMonth" && /2 assistant requests/.test(stop.message), String(stop));

r = await support(setUserPlan, { uid: "cust1", months: 1 });
check("13. support can look but not give Pro away", r.error === "permission-denied" && !isPro(await billing("cust1")), r);
r = await admin(setUserPlan, { uid: "cust1", months: 3 });
let b = await billing("cust1");
const days = (b.grantedProUntil.toMillis() - Date.now()) / 86400_000;
check("14. an admin gives three months of Pro", r.value?.ok && isPro(b) && b.planId === "free" && days > 88 && days < 93, days);
check("15. ...which lifts the assistant's limit", (await ask()) === null);
r = await support(getAdminUserDetail, { uid: "cust1" });
check("16. ...and shows as Pro in the console", r.value?.billing.planId === "pro" && r.value.billing.grantedProUntil === b.grantedProUntil.toMillis(), r);
await admin(setUserPlan, { uid: "cust1", months: 0 });
check("17. taking it back ends it", !isPro(await billing("cust1")));
r = await admin(setUserPlan, { uid: "cust1", months: 999 });
check("18. only the offered lengths", r.error === "invalid-argument", r);
r = await admin(setUserPlan, { uid: "ghost", months: 1 });
check("19. an unknown account is refused", r.error === "not-found", r);

sent.length = 0;
await db.collection("billing").doc("cust1").update({ planId: "pro", subscriptionStatus: "active", subscriptionId: "sub_c" });
r = await admin(cancelUserSubscription, { uid: "cust1" });
check("20. cancelling keeps the time already paid for", r.value?.ok && sent[0]?.path.endsWith("/sub_c/cancel") && sent[0].body.cancel_at_cycle_end === 1 && (await billing("cust1")).planId === "pro", sent);

status = 500;
r = await admin(setUserDisabled, { uid: "cust1", disabled: true });
check("21. no block while their subscription can't be cancelled", r.error === "unavailable" && !(await auth.getUser("cust1")).disabled, r);
status = 200; sent.length = 0;
r = await admin(setUserDisabled, { uid: "cust1", disabled: true });
check("22. blocking ends the subscription and the sign-in", r.value?.ok && sent[0]?.body.cancel_at_cycle_end === 0 && (await auth.getUser("cust1")).disabled && (await billing("cust1")).disabled === true, sent);
await admin(setUserDisabled, { uid: "cust1", disabled: false });
check("23. unblocking lets them back in", !(await auth.getUser("cust1")).disabled && (await billing("cust1")).disabled === false);
r = await admin(setUserDisabled, { uid: "admin2", disabled: true });
check("24. an admin can't block another admin", r.error === "permission-denied" && !(await auth.getUser("admin2")).disabled, r);
await db.collection("billing").doc("owner1").set({ planId: "free" });
r = await owner(setUserDisabled, { uid: "owner1", disabled: true });
check("25. nobody can block themselves", r.error === "failed-precondition", r);

const log = (await db.collection("adminAuditLogs").get()).docs.map((entry) => entry.data().action);
check("26. every change is in the audit log", ["plans.update", "plan.grant", "plan.ungrant", "subscription.cancel", "account.block", "account.unblock"].every((action) => log.includes(action)), log);

for (const x of out) console.log(`${x.ok ? "  PASS" : "  FAIL"}  ${x.n}${!x.ok && x.d ? "\n        " + x.d : ""}`);
console.log(`\n${out.filter((x) => x.ok).length} passed, ${out.filter((x) => !x.ok).length} failed`);
process.exit(out.every((x) => x.ok) ? 0 : 1);
