import { doc, onSnapshot } from "firebase/firestore";

import { activeLimits, LIMIT_LABEL } from "../utils/planLimits";
import { db } from "./firebase";

/**
 * The signed-in account's limits, kept live so checking one costs nothing.
 * Until they have loaded, everything is allowed: the server has the last word.
 */
let known = {};
let limits = [];
const listeners = new Set();

const learn = (part) => {
  known = { ...known, ...part };
  limits = activeLimits(known);
  listeners.forEach((listener) => listener());
};

export const readLimits = () => limits;

export const subscribeLimits = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Follows one account until the returned function is called. */
export const followLimits = (uid) => {
  const follow = (name, ref) =>
    onSnapshot(ref, (snapshot) => learn({ [name]: snapshot.data() }), () => learn({ [name]: undefined }));

  const stops = [
    follow("free", doc(db, "planLimits", "free")),
    follow("billing", doc(db, "billing", uid)),
    follow("usage", doc(db, "usageCounters", uid)),
  ];
  return () => {
    stops.forEach((stop) => stop());
    known = {};
    learn({});
  };
};

export const LIMIT_EVENT = "udo:plan-limit";

/** Says why something was stopped, with the way to Pro. LimitNotice shows it. */
export const announceLimit = (message) => window.dispatchEvent(new CustomEvent(LIMIT_EVENT, { detail: message }));

/** Throws if Free has no room for one more of these. Call it before saving something new. */
export const requireRoom = (field) => {
  const full = limits.find((limit) => limit.field === field && limit.used >= limit.cap);
  if (!full) return;
  const message = `Free includes ${full.cap} ${LIMIT_LABEL[field]}, and you've used them.`;
  announceLimit(message);
  throw Object.assign(new Error(message), { code: "plan/limit" });
};
