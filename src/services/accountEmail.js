import { httpsCallable } from "firebase/functions";

import { functions } from "./firebase";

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
    const { data } = await httpsCallable(functions, "sendAccountEmail", { timeout: 12_000 })({ kind, email });
    return data?.sent === true;
  } catch {
    return false;
  }
};
