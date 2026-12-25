import { httpsCallable } from "firebase/functions";

import { functions } from "./firebase";

/**
 * Asks our server for the designed email. False means it can't send one (email
 * isn't set up yet, or the server is out of reach), so the caller has Firebase
 * send its plain one instead.
 */
export const sendAccountEmail = async (kind, email) => {
  try {
    const { data } = await httpsCallable(functions, "sendAccountEmail", { timeout: 12_000 })({ kind, email });
    return data?.sent === true;
  } catch (error) {
    // Asking Firebase next would be a way round the limit.
    if (error?.details?.policyCode === "RATE_LIMITED") {
      throw Object.assign(new Error(error.message), { code: "auth/too-many-requests" });
    }
    return false;
  }
};
