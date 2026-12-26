import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";

import { IN_APP } from "../app/inApp";
import { usePlan } from "../hooks/usePlan";
import { isOnSale, useProPlan } from "../hooks/useProPlan";
import { cancelPro } from "../services/billing";
import { readLimits, subscribeLimits } from "../services/planLimits";
import { formatMoney } from "../utils/money";
import SettingRow from "./SettingRow";

const dateLabel = (date) =>
  date ? date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

/**
 * Plan, what's left of Free, cancelling, and the way to Pro.
 *
 * Renders nothing for a Free account while Pro isn't on sale and Free has no
 * limits, so the app looks exactly as it does today until an owner sets them.
 * Every state shown here comes from billing/{uid}, which only the server
 * writes. Buying happens on /pricing, beside the refund rules.
 */
function PlanCard() {
  const plan = usePlan();
  const offer = useProPlan();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ tone: "", text: "" });

  const isPro = plan.planId === "pro";
  // Pro that was given to them has nothing to renew or cancel.
  const sub = plan.givenUntil ? null : plan.subscription;
  const limits = useSyncExternalStore(subscribeLimits, readLimits);

  // The pricing page links here, and this card arrives after the page has.
  const card = useRef(null);
  const ready = !plan.loading && offer !== undefined;
  useEffect(() => {
    if (ready && window.location.hash === "#plan") card.current?.scrollIntoView({ block: "center" });
  }, [ready]);

  if (!ready) return null;
  // Google Play requires its own billing for subscriptions bought inside an
  // app, so the app shows the plan but never sells it.
  const canBuy = isOnSale(offer) && !IN_APP;
  const price = canBuy ? formatMoney(offer.priceMinor, offer.currency || "INR") : "";
  if (!isPro && !canBuy && limits.length === 0) return null;

  // The paid month is over and the renewal hasn't come through yet.
  const overdue = isPro && sub?.periodEnd < new Date();

  const cancel = async () => {
    const until = dateLabel(sub?.periodEnd) || "the end of this period";
    if (!window.confirm(overdue ? "Cancel Pro? Your latest payment hasn't come through, so it ends now." : `Cancel Pro? You keep it until ${until}, then move to Free.`)) return;
    setBusy(true);
    try {
      await cancelPro();
      setNote({ tone: "success", text: "Cancelled. Nothing more will be charged." });
    } catch (error) {
      setNote({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  };

  let summary;
  if (plan.givenUntil) summary = `Pro until ${dateLabel(plan.givenUntil)}, on us.`;
  else if (isPro && sub?.cancelAtPeriodEnd) summary = `Pro until ${dateLabel(sub.periodEnd) || "the end of this period"}, then Free.`;
  else if (overdue) summary = "Pro. Waiting for your latest payment.";
  else if (isPro) summary = sub?.periodEnd ? `Pro. Renews ${dateLabel(sub.periodEnd)}.` : "Pro.";
  else if (sub?.status === "halted") summary = "Free. Your last Pro payment didn't go through.";
  else summary = "Free.";

  const used = limits.map((limit) => `${limit.used} of ${limit.cap} ${limit.label}`).join(", ");

  return (
    <section className="panel settings" id="plan" ref={card} aria-labelledby="plan-title">
      <h2 id="plan-title">Plan</h2>

      <SettingRow
        label={summary}
        help={canBuy && !isPro
          ? `Pro removes ads${limits.length ? " and every limit" : " and the assistant's monthly limit"}. ${price} a month, cancel any time.`
          : null}
      >
        {canBuy && !isPro ? (
          <Link to="/pricing" className="btn btn-primary">See Pro</Link>
        ) : sub && !sub.cancelAtPeriodEnd ? (
          <button type="button" className="btn" onClick={cancel} disabled={busy}>
            {busy ? "Cancelling…" : "Cancel Pro"}
          </button>
        ) : null}
      </SettingRow>

      {used ? <p className="panel-note">You&apos;ve used {used}.</p> : null}

      {note.text ? (
        <p className={`setting-status is-${note.tone}`} role="status">{note.text}</p>
      ) : null}
    </section>
  );
}

export default PlanCard;
