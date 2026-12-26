import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

import { EMAIL_POLICY, extractDomain, normalizeEmail } from "./emailPolicy.js";
import { db } from "./firebaseAdmin.js";

const RATE_LIMIT_COLLECTION = "authRateLimits";

const getLimitForKey = (key) => {
  if (key.startsWith("ip:")) return EMAIL_POLICY.rateLimit.maxAttemptsPerIp;
  if (key.startsWith("email:")) return EMAIL_POLICY.rateLimit.maxAttemptsPerEmail;
  if (key.startsWith("mail:")) return EMAIL_POLICY.rateLimit.maxEmailsPerAddress;
  if (key.startsWith("mail-ip:")) return EMAIL_POLICY.rateLimit.maxEmailsPerIp;
  if (key === "mail-day") return EMAIL_POLICY.rateLimit.maxEmailsPerDay;
  return EMAIL_POLICY.rateLimit.maxAttemptsPerDevice;
};

const throwPolicyError = (policyCode, message) => {
  throw new HttpsError("failed-precondition", message, { policyCode });
};

export const enforceEmailPolicy = (email) => {
  const normalized = normalizeEmail(email);
  const domain = extractDomain(normalized);

  if (!normalized || !domain) {
    throwPolicyError(EMAIL_POLICY.errorCodes.INVALID_EMAIL, "Email address is invalid.");
  }

  if (EMAIL_POLICY.blockedDisposableDomains.length > 0 && EMAIL_POLICY.blockedDisposableDomains.includes(domain)) {
    throwPolicyError(
      EMAIL_POLICY.errorCodes.DISPOSABLE_EMAIL_BLOCKED,
      "Disposable email addresses are not allowed.",
    );
  }

  if (EMAIL_POLICY.allowedProviders.length > 0 && !EMAIL_POLICY.allowedProviders.includes(domain)) {
    throwPolicyError(EMAIL_POLICY.errorCodes.DOMAIN_NOT_ALLOWED, "Email domain is not allowed.");
  }

  return normalized;
};

/** Counts one attempt against each key, and refuses once any of them is full. */
export const enforceRateLimit = async (keys) => {
  const now = Date.now();

  await db.runTransaction(async (transaction) => {
    const docs = await Promise.all(
      keys.map((key) => transaction.get(db.collection(RATE_LIMIT_COLLECTION).doc(key))),
    );

    for (let index = 0; index < docs.length; index += 1) {
      const snap = docs[index];
      const key = keys[index];
      const limit = getLimitForKey(key);
      const windowMs = (key === "mail-day" ? 86_400 : EMAIL_POLICY.rateLimit.windowSeconds) * 1000;
      const data = snap.exists ? snap.data() : {};
      const windowStart = data.windowStart || now;
      const count = windowStart + windowMs < now ? 0 : data.count || 0;

      if (count >= limit) {
        throwPolicyError(
          EMAIL_POLICY.errorCodes.RATE_LIMITED,
          "Too many attempts. Please try again later.",
        );
      }

      const nextWindowStart = windowStart + windowMs < now ? now : windowStart;

      transaction.set(
        db.collection(RATE_LIMIT_COLLECTION).doc(key),
        {
          count: count + 1,
          windowStart: nextWindowStart,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    }
  });
};
