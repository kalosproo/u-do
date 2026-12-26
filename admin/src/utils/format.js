/**
 * Formatting shared by every screen.
 *
 * These were inline in Overview and would have been copied into each new page.
 * One definition means a timestamp reads the same everywhere, which matters
 * more here than usual: an operator comparing two screens is comparing numbers.
 */

/** Firestore timestamps arrive as objects from listeners and numbers from callables. */
export const toMillis = (value) => {
  if (!value) return null;
  if (typeof value === "number") return value;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  return null;
};

export const timeAgo = (value) => {
  const millis = toMillis(value);
  if (!millis) return "—";

  const seconds = Math.round((Date.now() - millis) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
};

const DATE = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export const formatDate = (value) => {
  const millis = toMillis(value);
  return millis ? DATE.format(new Date(millis)) : "—";
};

export const formatCount = (value) =>
  typeof value === "number" ? value.toLocaleString("en-IN") : String(value ?? "—");

export const formatMoney = (value) => {
  if (!value || typeof value.amountMinor !== "number") return "—";
  const major = value.amountMinor / 100;
  return `${value.currency === "INR" ? "₹" : ""}${major.toLocaleString("en-IN")}`;
};

export const shortId = (uid) => (uid ? `${uid.slice(0, 6)}…` : "unknown");

/** "task_created" and "plan.grant", as something to read. */
export const words = (key) => {
  const text = String(key ?? "").replace(/[._]/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** A callable's HttpsError, reduced to the sentence worth showing. */
/** Firebase's sign-in codes, in words. */
export const signInError = (error) => {
  switch (error?.code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match. If you only ever used Google, set a password first.";
    case "auth/invalid-verification-code":
      return "That code isn't right or has run out. Type the newest one.";
    case "auth/user-disabled":
      return "This account is blocked. Ask an owner.";
    case "auth/operation-not-allowed":
      return "Authenticator codes aren't switched on for this Firebase project yet. See docs/ADMIN.md.";
    case "auth/requires-recent-login":
    case "auth/user-token-expired":
    case "auth/totp-challenge-timeout":
      return "That took too long. Sign in again.";
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid-please-pass-a-valid-api-key":
      return "This deployment's Firebase API key is wrong or missing. Check VITE_FIREBASE_API_KEY.";
    case "auth/network-request-failed":
      return "Could not reach Firebase. Check your connection and try again.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes and try again.";
    default:
      return error?.message || "Sign-in failed.";
  }
};

export const readableError = (error, fallback) =>
  error?.message || fallback || "Something went wrong.";
