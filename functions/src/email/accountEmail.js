import { getAuth } from "firebase-admin/auth";
import { HttpsError, onCall } from "firebase-functions/v2/https";

import { enforceEmailPolicy, enforceRateLimit } from "../authLimits.js";
import { clientIp } from "../emailPolicy.js";
import { logServerError } from "../errors/report.js";
import { ACCOUNT_EMAILS, composeAccountEmail } from "./accountCore.js";
import { APP_URL } from "./layout.js";
import { canSend, RESEND_API_KEY, sendEmail } from "./send.js";

/**
 * "Confirm your email" and "Reset your password", in U.Do's own design.
 *
 * Firebase can send both, but only as a plain note signed by a project number.
 * It stays the fallback: `sent: false` tells the app to ask Firebase instead,
 * so nobody is locked out while email isn't set up here or Resend is down.
 */
export const sendAccountEmail = onCall({ secrets: [RESEND_API_KEY] }, async (request) => {
  const kind = request.data?.kind;
  if (!ACCOUNT_EMAILS.includes(kind)) throw new HttpsError("invalid-argument", "There's no such email.");
  if (kind === "confirm" && !request.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  if (!canSend()) return { sent: false };

  // Only ever to the address on the caller's own account, or the one typed into the reset form.
  const own = kind === "confirm" ? await getAuth().getUser(request.auth.uid) : null;
  if (own && (own.emailVerified || !own.email)) return { sent: true };
  const email = own ? own.email : enforceEmailPolicy(request.data?.email);

  await enforceRateLimit([`mail:${email}`, `mail-ip:${clientIp(request)}`]);

  try {
    const account = own ?? (await getAuth().getUserByEmail(email).catch((error) => {
      if (error?.code === "auth/user-not-found") return null;
      throw error;
    }));
    // The same answer as for a real account, so the form can't be used to find out who has one.
    if (!account || account.disabled) return { sent: true };

    const link = kind === "confirm"
      ? await getAuth().generateEmailVerificationLink(email, { url: `${APP_URL}/` })
      : await getAuth().generatePasswordResetLink(email, { url: `${APP_URL}/login` });
    await sendEmail({ to: account.email, ...composeAccountEmail(kind, link) });
    return { sent: true };
  } catch (error) {
    await logServerError("sendAccountEmail", error);
    return { sent: false };
  }
});
