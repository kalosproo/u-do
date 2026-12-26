import { httpsCallable } from "firebase/functions";

import { auth, functions } from "./firebase";

const asked = {};

/**
 * Asks our server for the designed email. False means it can't send one (email
 * isn't set up yet, a limit is reached, or the server is out of reach), so the
 * caller has Firebase send its plain one instead.
 */
export const sendAccountEmail = async (kind, email = "") => {
  // Spark installations use Firebase Auth's native verification and reset mail.
  if (import.meta.env.VITE_USE_EMULATORS !== "true" && import.meta.env.VITE_CUSTOM_EMAIL !== "true") return false;
  // Two of ours and still asking: they may not be arriving, so Firebase has a go.
  const key = kind + email;
  asked[key] = (asked[key] || 0) + 1;
  if (asked[key] > 2) return false;

  try {
    if (import.meta.env.VITE_USE_EMULATORS !== "true") {
      const headers = { "Content-Type": "application/json" };
      if (kind === "confirm") headers.Authorization = "Bearer " + await auth.currentUser.getIdToken();
      // Not through /api: the limit per visitor would then count everyone on the website as one.
      const result = await fetch("https://udo-admin-api.udo-admin-worker.workers.dev/sendAccountEmail", { headers, method: "POST", credentials: "omit", redirect: "error",
        body: JSON.stringify({ kind, email }), signal: AbortSignal.timeout(12000) });
      return result.ok && (await result.json()).sent === true;
    }
    const { data } = await httpsCallable(functions, "sendAccountEmail", { timeout: 12_000 })({ kind, email });
    return data?.sent === true;
  } catch {
    return false;
  }
};
