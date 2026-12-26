import { httpsCallable } from "firebase/functions";

import { TERMS_VERSION } from "../utils/consent";
import { auth, functions } from "./firebase";

async function payment(name, payload = {}) {
  if (import.meta.env.VITE_USE_EMULATORS === "true") return httpsCallable(functions, name)(payload);
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in again.");
  const token = await user.getIdToken();
  if (auth.currentUser !== user) throw new Error("Session changed.");
  const endpoint = import.meta.env.MODE === "app"
    ? "https://udo-admin-api.udo-admin-worker.workers.dev/" : "/api/";
  const response = await fetch(endpoint + name, {
    method: "POST", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(45000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Payment operation unavailable.");
  if (auth.currentUser !== user) throw new Error("Session changed.");
  return { data };
}

/**
 * Upgrading to Pro through Razorpay Checkout.
 *
 * The browser only collects the payment. It never decides who is Pro: the
 * server starts the subscription, then activates it once Razorpay says it is
 * paid, by its signed webhook or when asked. Closing this tab mid-way loses
 * nothing: the webhook still arrives.
 */

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
let loading;

const loadCheckout = () => {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = CHECKOUT_SRC;
    script.async = true;
    script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Checkout didn't load.")));
    script.onerror = () => {
      loading = undefined;
      reject(new Error("Couldn't reach the payment page. Check your connection and try again."));
    };
    document.head.appendChild(script);
  });
  return loading;
};

const message = (error, fallback) => error?.message || fallback;

/**
 * Opens Checkout, for someone who has just agreed to this price every month.
 * The server records that and refuses if the price has changed since. Resolves "paid" when Razorpay reports the payment went
 * through (the plan follows once the webhook lands), "closed" if the person
 * backed out.
 */
export const startPro = async (user, priceMinor) => {
  if (!user || user.uid !== auth.currentUser?.uid) throw new Error("Sign in again.");
  const created = await payment("createProSubscription", { agreed: true, priceMinor, termsVersion: TERMS_VERSION });
  const Razorpay = await loadCheckout();
  if (user.uid !== auth.currentUser?.uid) throw new Error("Session changed.");
  const { subscriptionId, keyId } = created.data;

  // A failed attempt stays inside Checkout, which shows why and lets them retry.
  return new Promise((resolve) => {
    const checkout = new Razorpay({
      key: keyId,
      subscription_id: subscriptionId,
      name: "U.Do",
      description: "U.Do Pro",
      prefill: { name: user?.displayName || "", email: user?.email || "" },
      theme: { color: "#111111" },
      handler: () => resolve("paid"),
      modal: { ondismiss: () => resolve("closed") },
    });
    checkout.open();
  });
};

/** Whether Pro is on. The server asks Razorpay when it hasn't heard yet. */
export const checkPro = async () => (await payment("confirmProSubscription")).data.pro === true;

/** After paying. Razorpay needs a moment itself, so this asks a few times. */
export const waitForPro = async () => {
  for (const seconds of [1, 3, 6, 10, 15]) {
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    if (await checkPro().catch(() => false)) return true;
  }
  return false;
};

/** Pro until the end of the period already paid for, then Free. */
export const cancelPro = async () => {
  try {
    await payment("cancelProSubscription");
  } catch (error) {
    throw new Error(message(error, "Couldn't cancel right now."));
  }
};
