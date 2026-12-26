import { onCall } from "firebase-functions/v2/https";
import { enforceEmailPolicy, enforceRateLimit } from "./authLimits.js";
import { buildRateKeys, clientIp } from "./emailPolicy.js";

/**
 * The brake in front of sign-in, called before any credential reaches Firebase.
 *
 * It has been deployed since the auth work landed and nothing called it, so
 * every login path has been unthrottled this whole time.
 */
export const authorizeAuthAttempt = onCall(async (request) => {
  const { email = "", deviceId = "", mode = "login" } = request.data || {};

  // A provider sign-in has no address to apply the email policy to yet — the
  // popup has not returned. Running the policy anyway would reject it as an
  // invalid email and block every Google sign-in outright. The attempt is
  // still counted, by IP and by device.
  const federated = mode === "google";
  const normalizedEmail = federated ? "" : enforceEmailPolicy(email);

  await enforceRateLimit(buildRateKeys({ ip: clientIp(request), email: normalizedEmail, deviceId }));

  return {
    ok: true,
    mode,
    normalizedEmail,
  };
});

// Admin console. Every callable below is gated on the `admin` custom claim and
// reads through the Admin SDK, so nothing here widens what a normal account can
// see. firebaseAdmin.js is the shared init both sides depend on.
export { getAdminIdentity, setAdminClaim } from "./admin/claims.js";
export { getAdminOverview } from "./admin/overview.js";
export { listAdminUsers, findAdminUser, getAdminUserDetail } from "./admin/users.js";
export { seedPlanLimits, updatePlans, backfillBilling } from "./admin/billing.js";
export { setUserPlan, setUserDisabled, cancelUserSubscription } from "./admin/accounts.js";

// Reminders. The scheduled one derives each person's local time from the IANA
// zone they stored, so it cannot drift across a DST change; the two triggers
// fire on the event itself and ignore the clock.
// The assistant. Its key was in the browser bundle until now; it is a
// Firebase secret here and the client only ever sees the answer.
export { askAssistant } from "./ai/assistant.js";

// Account deletion. Half of what has to go is unreachable by the person who
// owns it, so this cannot be done from the client.
export { deleteMyAccount } from "./account/delete.js";
export { signOutEverywhere } from "./account/security.js";

export { sendScheduledReminders } from "./notifications/digest.js";
export { onFriendRequest, onFriendAdded } from "./notifications/friends.js";
export { sendTestPush } from "./notifications/test.js";
export { sendEmailDigests, emailUnsubscribe } from "./email/email.js";
export { sendAccountEmail } from "./email/accountEmail.js";
export { getCalendarFeedUrl, calendarFeed } from "./calendar/calendar.js";

// Usage and activity for the admin console. The console has read these since
// it was built; until now nothing on the server wrote them.
export { onUserCreated, onWorkspaceWrite, onFriendsChanged } from "./usage/track.js";

// Crash reports into the errorLogs panel the admin Overview already shows.
export { reportClientError, pruneErrorLogs } from "./errors/report.js";

// Pro through Razorpay. Off until a price, a Razorpay plan and the keys exist.
export { createProSubscription, cancelProSubscription, checkOverduePro, razorpayWebhook } from "./billing/razorpay.js";
