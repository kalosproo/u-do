import { getAuth } from "firebase-admin/auth";
import { HttpsError, onCall } from "firebase-functions/v2/https";

import { enforceEmailPolicy, enforceRateLimit } from "../authLimits.js";
import { clientIp } from "../emailPolicy.js";
import { logServerError } from "../errors/report.js";
import { ACCOUNT_EMAILS, composeAccountEmail } from "./accountCore.js";
import { APP_URL } from "./layout.js";
import { canSend, RESEND_API_KEY, sendEmail } from "./send.js";

/** Long enough for a slow sign-up, short enough that "send it again" later isn't a second welcome. */
const NEW_FOR_MS = 10 * 60 * 1000;

/**
 * "Confirm your email" and "Reset your password", in U.Do's own design.
 *
 * Firebase can send both, but only as a plain note signed by a project number.
 * It stays the fallback: `sent: false` tells the app to ask Firebase instead,
 * whenever email isn't set up here, Resend is down or a limit is reached. The
 * limits hand over rather than refuse, or a stranger could use them up to stop
 * someone getting back into their account.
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

  try {
    await enforceRateLimit([`mail:${email}`, `mail-ip:${clientIp(request)}`, "mail-day"]);
  } catch {
    return { sent: false };
  }

  // Sending takes longer than finding nobody, and the wait shouldn't say which it was.
  const evenly = kind === "reset" ? new Promise((resolve) => { setTimeout(resolve, 1000); }) : null;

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
    const isNew = Date.now() - Date.parse(account.metadata.creationTime) < NEW_FOR_MS;
    await sendEmail({ to: account.email, ...composeAccountEmail(kind === "confirm" && isNew ? "first" : kind, link) });
    return { sent: true };
  } catch (error) {
    await logServerError("sendAccountEmail", error);
    return { sent: false };
  } finally {
    await evenly;
  }
});
