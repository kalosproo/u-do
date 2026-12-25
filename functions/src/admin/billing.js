import { getAuth } from "firebase-admin/auth";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";

import { db } from "../firebaseAdmin.js";

import { ADMIN_ROLES, requireAdmin } from "./guard.js";
import { writeAuditLog } from "./audit.js";
import { createRazorpayPlan, hasRazorpayKeys, KEY_ID, KEY_SECRET } from "../billing/razorpay.js";
import { DEFAULT_USAGE, LIMIT_FIELDS, PLANS, PLAN_IDS } from "../schema/plans.js";
import { logServerError } from "../errors/report.js";


const monthKey = () => new Date().toISOString().slice(0, 7);

/**
 * Publishes the plan table from schema/plans.js into Firestore, where the
 * admin app and the consumer app read it. Safe to run repeatedly: anything
 * already set there, a price or a limit, is kept.
 */
export const seedPlanLimits = onCall(async (request) => {
  const admin = requireAdmin(request, { minimumRole: ADMIN_ROLES.OWNER });

  const batch = db.batch();

  for (const plan of Object.values(PLANS)) {
    const ref = db.collection("planLimits").doc(plan.planId);
    const existing = (await ref.get()).data() || {};

    batch.set(ref, {
      ...plan,
      ...existing,
      limits: { ...plan.limits, ...existing.limits, friends: null },
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  await batch.commit();

  await writeAuditLog(db, {
    admin,
    action: "plans.seed",
    metadata: { planIds: Object.keys(PLANS) },
  });

  return { ok: true, planIds: Object.keys(PLANS) };
});

const MIN_PRICE = 100; // ₹1, the least Razorpay charges.
const MAX_PRICE = 1_000_000; // ₹10,000: a slipped extra zero stops here.
const MAX_LIMIT = 100_000;

/**
 * Who sells Pro. Indian e-commerce rules want this in front of every customer,
 * so Pro can't go on sale while any of it is missing. auditedOn is the day an
 * owner last checked the app for dark patterns: see docs/LEGAL.md.
 */
const SELLER_FIELDS = ["legalName", "address", "phone", "email", "grievanceOfficer", "auditedOn"];

const cleanSeller = (seller) => {
  const clean = Object.fromEntries([...SELLER_FIELDS, "gstin"].map((field) => [field, String(seller?.[field] ?? "").trim().slice(0, 300)]));
  const complete = SELLER_FIELDS.every((field) => clean[field])
    && /^\S+@\S+\.\S+$/.test(clean.email)
    && clean.phone.replace(/\D/g, "").length >= 10
    && /^\d{4}-\d{2}-\d{2}$/.test(clean.auditedOn);
  return { clean, complete };
};

const wholeNumber = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

/**
 * Sets the Pro price, the Free limits, and whether those limits hold.
 *
 * A null price takes Pro off sale. Limits can only be enforced while Pro is on
 * sale, so nobody is ever stopped without a way to carry on.
 */
export const updatePlans = onCall({ secrets: [KEY_ID, KEY_SECRET] }, async (request) => {
  const admin = requireAdmin(request, { minimumRole: ADMIN_ROLES.OWNER });
  const { priceMinor = null, enforced = false, limits = {} } = request.data || {};
  const seller = cleanSeller(request.data?.seller);

  if (priceMinor !== null && !wholeNumber(priceMinor, MIN_PRICE, MAX_PRICE)) {
    throw new HttpsError("invalid-argument", "The price has to be between ₹1 and ₹10,000.");
  }
  if (LIMIT_FIELDS.some((field) => limits[field] !== null && !wholeNumber(limits[field], 0, MAX_LIMIT))) {
    throw new HttpsError("invalid-argument", "Each limit has to be a whole number, or empty for no limit.");
  }
  if (priceMinor !== null && !seller.complete) {
    throw new HttpsError("failed-precondition", "Fill in who sells Pro first. Customers have a right to see it before they pay.");
  }
  if (enforced === true && priceMinor === null) {
    throw new HttpsError("failed-precondition", "Set a Pro price first, so people who reach a limit can upgrade.");
  }

  const freeRef = db.collection("planLimits").doc(PLAN_IDS.FREE);
  const proRef = db.collection("planLimits").doc(PLAN_IDS.PRO);
  const [free, pro] = (await db.getAll(freeRef, proRef)).map((snap) => snap.data() || {});

  const sale = { priceMinor, razorpayPlanId: null, razorpayKeyId: null, testMode: false };
  if (priceMinor !== null) {
    if (!hasRazorpayKeys()) {
      throw new HttpsError("failed-precondition", "Razorpay isn't connected yet. Add its keys first: see docs/PAYMENTS.md.");
    }
    const keyId = KEY_ID.value();
    // A plan belongs to the keys that made it, so going from test to live needs a new one.
    const reuse = pro.razorpayPlanId && pro.priceMinor === priceMinor && pro.razorpayKeyId === keyId;
    try {
      sale.razorpayPlanId = reuse ? pro.razorpayPlanId : await createRazorpayPlan(priceMinor);
    } catch (error) {
      await logServerError("updatePlans", error);
      throw new HttpsError("unavailable", "Razorpay didn't accept that price. Nothing was changed.");
    }
    sale.razorpayKeyId = keyId;
    sale.testMode = keyId.startsWith("rzp_test_");
  }

  const nextLimits = { ...Object.fromEntries(LIMIT_FIELDS.map((field) => [field, limits[field]])), friends: null };
  const updatedAt = FieldValue.serverTimestamp();
  const batch = db.batch();
  batch.set(freeRef, { ...PLANS[PLAN_IDS.FREE], ...free, limits: nextLimits, enforced: enforced === true, updatedAt });
  batch.set(proRef, { ...PLANS[PLAN_IDS.PRO], ...pro, ...sale, seller: seller.clean, updatedAt });
  await batch.commit();

  await writeAuditLog(db, {
    admin,
    action: "plans.update",
    metadata: { priceMinor, enforced: enforced === true, limits: nextLimits, testMode: sale.testMode },
  });

  return { ok: true, testMode: sale.testMode };
});

/**
 * Gives every existing account a billing record and a usage record.
 *
 * Without this the Overview would report zero users, because every count on
 * the dashboard is derived from `billing` rather than from Auth. Run it once
 * after deploying, then again only if you import accounts some other way.
 *
 * Existing documents are never overwritten — a user already on Pro stays on
 * Pro. Auth is paged 1000 at a time and writes go out in batches of 400, so
 * this holds steady on a large user base.
 */
export const backfillBilling = onCall({ timeoutSeconds: 540 }, async (request) => {
  const admin = requireAdmin(request, { minimumRole: ADMIN_ROLES.OWNER });

  const auth = getAuth();
  let pageToken;
  let scanned = 0;
  let created = 0;

  do {
    const page = await auth.listUsers(1000, pageToken);
    pageToken = page.pageToken;
    scanned += page.users.length;

    for (let index = 0; index < page.users.length; index += 400) {
      const slice = page.users.slice(index, index + 400);
      const refs = slice.map((user) => db.collection("billing").doc(user.uid));
      const existing = await db.getAll(...refs);
      const batch = db.batch();
      let writes = 0;

      slice.forEach((user, position) => {
        if (existing[position].exists) return;

        const createdAt = user.metadata.creationTime
          ? Timestamp.fromDate(new Date(user.metadata.creationTime))
          : FieldValue.serverTimestamp();

        batch.set(refs[position], {
          uid: user.uid,
          email: user.email || null,
          planId: PLAN_IDS.FREE,
          subscriptionStatus: null,
          subscriptionId: null,
          provider: null,
          disabled: user.disabled === true,
          currentPeriodEnd: null,
          grantedProUntil: null,
          createdAt,
          updatedAt: FieldValue.serverTimestamp(),
          source: "backfill",
        });

        batch.set(
          db.collection("usageCounters").doc(user.uid),
          {
            uid: user.uid,
            counters: DEFAULT_USAGE,
            monthKey: monthKey(),
            lastActiveAt: null,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );

        writes += 1;
      });

      if (writes > 0) {
        await batch.commit();
        created += writes;
      }
    }
  } while (pageToken);

  await writeAuditLog(db, {
    admin,
    action: "billing.backfill",
    metadata: { scanned, created },
  });

  return { ok: true, scanned, created };
});
