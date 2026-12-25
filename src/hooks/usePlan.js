import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";

import { db } from "../services/firebase";
import { isPro } from "../utils/planLimits";
import { useAuth } from "./useAuth";

const FREE = { planId: "free", label: "Free", adsEnabled: true };

const describe = (planId) => ({
  planId,
  label: planId === "pro" ? "Pro" : "Free",
  // Pro is ad-free. Asked here rather than at each ad slot.
  adsEnabled: planId !== "pro",
});

/**
 * The signed-in account's plan, read-only.
 *
 * billing/{uid} is written exclusively by the server, and Firestore rules let
 * the owner read it but never write it — so this hook can show a plan but
 * nothing in the consumer app can change one. That is the whole point: a plan
 * the client could set would not be a plan.
 *
 * A missing document means Free, which is also what a brand-new account looks
 * like for the moment between signup and the server writing its record.
 *
 * The settled value carries the uid it belongs to, and the signed-out case is
 * derived on the way out rather than written into state — so nothing sets
 * state synchronously inside the effect, and signing out cannot briefly show
 * the previous account's plan.
 */
export function usePlan() {
  const { user } = useAuth();
  const [settled, setSettled] = useState({ uid: null, planId: "free", record: {} });

  useEffect(() => {
    if (!user) return undefined;

    const unsubscribe = onSnapshot(
      doc(db, "billing", user.uid),
      (snapshot) => {
        const record = snapshot.exists() ? snapshot.data() : {};
        setSettled({ uid: user.uid, planId: isPro(record) ? "pro" : "free", record });
      },
      () => setSettled({ uid: user.uid, planId: "free", record: {} }),
    );

    return unsubscribe;
  }, [user]);

  if (!user) return { ...FREE, subscription: null, loading: false };

  const loading = settled.uid !== user.uid;
  const record = loading ? {} : settled.record;
  return {
    ...describe(loading ? "free" : settled.planId),
    // No ad until the plan is known, so a Pro account never sees one flash in.
    adsEnabled: !loading && settled.planId !== "pro",
    // What the Plan card needs to say about a subscription. Read-only, like the rest.
    subscription: record.subscriptionId
      ? {
          status: record.subscriptionStatus || "pending",
          cancelAtPeriodEnd: record.cancelAtPeriodEnd === true,
          periodEnd: record.currentPeriodEnd?.toDate?.() || null,
        }
      : null,
    // Set only when Pro was given to them rather than paid for.
    givenUntil: !loading && settled.planId === "pro" && record.planId !== "pro" ? record.grantedProUntil.toDate() : null,
    loading,
  };
}
