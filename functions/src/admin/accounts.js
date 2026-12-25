import { getAuth } from "firebase-admin/auth";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";

import { db } from "../firebaseAdmin.js";
import { cancelAtPeriodEnd, cancelSubscriptionNow, KEY_ID, KEY_SECRET } from "../billing/razorpay.js";
import { RESEND_API_KEY } from "../email/send.js";
import { ADMIN_ROLES, requireAdmin } from "./guard.js";
import { writeAuditLog } from "./audit.js";

/**
 * What an admin can do to one account. Each of these needs the admin role
 * (support can only look) and is written to the audit log.
 */

const targetOf = async (request) => {
  const admin = requireAdmin(request, { minimumRole: ADMIN_ROLES.ADMIN });
  const uid = String(request.data?.uid || "").trim();
  if (!uid) throw new HttpsError("invalid-argument", "uid is required.");

  const ref = db.collection("billing").doc(uid);
  const billing = (await ref.get()).data();
  if (!billing) throw new HttpsError("not-found", "No billing record for that account. Run Backfill billing in Settings first.");
  return { admin, uid, ref, billing };
};

const GRANT_MONTHS = [0, 1, 3, 12];

/**
 * Gives Pro for free until a date, or takes it back with 0 months. Kept apart
 * from planId, which only Razorpay's webhook writes: a gift never looks like
 * a payment, and a subscription ending never takes a gift with it.
 */
export const setUserPlan = onCall(async (request) => {
  const { admin, uid, ref } = await targetOf(request);
  const { months } = request.data;
  if (!GRANT_MONTHS.includes(months)) throw new HttpsError("invalid-argument", "Choose 1, 3 or 12 months.");

  const until = new Date();
  until.setMonth(until.getMonth() + months);
  const grantedProUntil = months ? Timestamp.fromDate(until) : null;
  await ref.update({ grantedProUntil, updatedAt: FieldValue.serverTimestamp() });

  await writeAuditLog(db, { admin, action: months ? "plan.grant" : "plan.ungrant", targetUid: uid, metadata: { months } });
  return { ok: true };
});

/** Stops the next charge. They keep Pro for the time they have paid for. */
export const cancelUserSubscription = onCall({ secrets: [KEY_ID, KEY_SECRET, RESEND_API_KEY] }, async (request) => {
  const { admin, uid } = await targetOf(request);
  await cancelAtPeriodEnd(uid);
  await writeAuditLog(db, { admin, action: "subscription.cancel", targetUid: uid });
  return { ok: true };
});

/**
 * Blocks an account from signing in, or lets it back in. Nothing is deleted.
 *
 * A subscription is cancelled first: someone who can't get in must not keep
 * being charged, and if Razorpay can't be reached the block doesn't happen.
 */
export const setUserDisabled = onCall({ secrets: [KEY_ID, KEY_SECRET] }, async (request) => {
  const { admin, uid, ref, billing } = await targetOf(request);
  const disabled = request.data.disabled === true;

  if (uid === admin.uid) throw new HttpsError("failed-precondition", "You can't block your own account.");

  const auth = getAuth();
  const target = await auth.getUser(uid).catch(() => null);
  if (!target) throw new HttpsError("not-found", "No account with that UID.");
  if (target.customClaims?.admin === true && admin.role !== ADMIN_ROLES.OWNER) {
    throw new HttpsError("permission-denied", "Only an owner can block another admin.");
  }

  if (disabled) {
    await cancelSubscriptionNow(billing).catch(() => {
      throw new HttpsError("unavailable", "Couldn't cancel their subscription, so the account wasn't blocked. Try again in a moment.");
    });
  }
  await auth.updateUser(uid, { disabled });
  if (disabled) await auth.revokeRefreshTokens(uid);
  await ref.update({ disabled, updatedAt: FieldValue.serverTimestamp() });

  await writeAuditLog(db, { admin, action: disabled ? "account.block" : "account.unblock", targetUid: uid });
  return { ok: true };
});
