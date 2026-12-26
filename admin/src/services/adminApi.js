import { httpsCallable } from "firebase/functions";

import { auth, functions } from "./firebase.js";

const hosted = ["u-do-admin.vercel.app", "admin-git-free-worker-services-kalospros-projects.vercel.app"]
  .includes(window.location.hostname);
export const workerOrigin = import.meta.env.VITE_ADMIN_WORKER_ORIGIN?.trim() ||
  (hosted ? window.location.origin : "");

export async function workerRead(name) {
  const url = new URL(workerOrigin);
  if (url.origin !== workerOrigin || (url.protocol !== "https:" &&
    !(import.meta.env.DEV && ["127.0.0.1", "localhost"].includes(url.hostname)))) {
    throw new Error("Invalid admin Worker origin.");
  }
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in again.");
  const prefix = workerOrigin === window.location.origin ? "/api/" : "/";
  const response = await fetch(new URL(prefix + name, url), {
    method: "POST",
    headers: { Authorization: "Bearer " + await user.getIdToken() },
    credentials: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Admin request failed.");
  if (user !== auth.currentUser || (name === "getAdminIdentity" && data.uid !== user.uid))
    throw new Error("Admin session changed. Sign in again.");
  return data;
}

/**
 * Thin wrappers over the admin callables. Anything that reads another person's
 * account, or changes state, goes through here rather than through Firestore
 * directly — the browser never holds the privilege to do it itself.
 */
const call = (name) => async (payload = {}) => {
  if (workerOrigin) {
    if (name === "getAdminIdentity" || name === "getAdminOverview") return workerRead(name);
    throw new Error("This operation isn't available on the read-only Worker yet.");
  }
  const fn = httpsCallable(functions, name);
  const result = await fn(payload);
  return result.data;
};

export const getAdminIdentity = call("getAdminIdentity");
export const getAdminOverview = call("getAdminOverview");
export const listAdminUsers = call("listAdminUsers");
export const findAdminUser = call("findAdminUser");
export const getAdminUserDetail = call("getAdminUserDetail");
export const setAdminClaim = call("setAdminClaim");
export const seedPlanLimits = call("seedPlanLimits");
export const backfillBilling = call("backfillBilling");
export const updatePlans = call("updatePlans");
export const setUserPlan = call("setUserPlan");
export const cancelUserSubscription = call("cancelUserSubscription");
export const setUserDisabled = call("setUserDisabled");
