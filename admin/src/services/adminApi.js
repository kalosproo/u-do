import { httpsCallable } from "firebase/functions";

import { auth, functions } from "./firebase.js";

const hosted = window.location.hostname === "u-do-admin.vercel.app";
export const workerOrigin = import.meta.env.VITE_ADMIN_WORKER_ORIGIN?.trim() ||
  (hosted ? window.location.origin : "");

let managedUser = null;
export async function workerRead(name, payload = {}) {
  const url = new URL(workerOrigin);
  if (url.origin !== workerOrigin || (url.protocol !== "https:" &&
    !(import.meta.env.DEV && ["127.0.0.1", "localhost"].includes(url.hostname)))) {
    throw new Error("Invalid admin Worker origin.");
  }
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in again.");
  if (name === "getAdminIdentity") managedUser = null;
  if (!["getAdminIdentity", "getAdminOverview", "listErrors"].includes(name) && user !== managedUser)
    throw new Error("This operation is unavailable in read-only mode.");
  const prefix = workerOrigin === window.location.origin ? "/api/" : "/";
  const response = await fetch(new URL(prefix + name, url), {
    method: "POST",
    headers: { Authorization: "Bearer " + await user.getIdToken(), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    credentials: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error || "Admin request failed.");
  if (user !== auth.currentUser || (name === "getAdminIdentity" && data.uid !== user.uid))
    throw new Error("Admin session changed. Sign in again.");
  if (name === "getAdminIdentity" && data.managed === true) managedUser = user;
  return data;
}

/**
 * Thin wrappers over the admin callables. Anything that reads another person's
 * account, or changes state, goes through here rather than through Firestore
 * directly — the browser never holds the privilege to do it itself.
 */
const call = (name) => async (payload = {}) => {
  if (workerOrigin) return workerRead(name, payload);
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
export async function backfillBilling() {
  if (!workerOrigin) return call("backfillBilling")();
  const total = { ok: true, scanned: 0, created: 0 };
  let pageToken;
  do {
    const page = await workerRead("backfillBilling", { pageToken });
    total.scanned += page.scanned;
    total.created += page.created;
    if (pageToken && page.nextPageToken === pageToken) throw new Error("Could not advance through accounts.");
    pageToken = page.nextPageToken;
  } while (pageToken);
  return total;
}
export const moveDatabase = (how) => async () => {
  let part = { cursor: null };
  do {
    const { cursor } = part;
    part = await workerRead("moveDatabase", { how, cursor });
    if (part.cursor && part.cursor === cursor) throw new Error("It stopped moving. Run it again.");
  } while (part.cursor);
  return part;
};
/** To a date and time, or back again with the code a restore gave. */
export const restoreDatabase = async (answer) => {
  const code = /^[\w-]{40,200}$/.test(answer.trim());
  const time = new Date(answer);
  if (!code && Number.isNaN(time.getTime())) throw new Error("Write it like 2026-12-31 21:30.");
  return workerRead("restoreDatabase", { at: code ? answer.trim() : time.toISOString() });
};
export const updatePlans = call("updatePlans");
export const setUserPlan = call("setUserPlan");
export const cancelUserSubscription = call("cancelUserSubscription");
export const setUserDisabled = call("setUserDisabled");
