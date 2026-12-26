import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";

import { IN_APP } from "../app/inApp";
import { useAuth } from "../hooks/useAuth";
import { usePlan } from "../hooks/usePlan";
import { useProPlan } from "../hooks/useProPlan";
import { cancelPro, isOnSale, startPro } from "../services/billing";
import { readLimits, subscribeLimits } from "../services/planLimits";
import { formatMoney } from "../utils/money";
import SettingRow from "./SettingRow";
import "../styles/legal.css";

const dateLabel = (date) =>
  date ? date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

/**
 * Plan, what's left of Free, and upgrade.
 *
 * Renders nothing for a Free account while Pro isn't on sale and Free has no
 * limits, so the app looks exactly as it does today until an owner sets them.
 * Every state shown here comes from billing/{uid}, which only the server
 * writes: paying moves it to Pro when Razorpay's webhook confirms, not when
 * the checkout window closes.
 */
function PlanCard() {
  const { user } = useAuth();
  const plan = usePlan();
  const offer = useProPlan();
  const [agreeing, setAgreeing] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState({ tone: "", text: "" });

  const isPro = plan.planId === "pro";
  // Pro that was given to them has nothing to renew or cancel.
  const sub = plan.givenUntil ? null : plan.subscription;
  const limits = useSyncExternalStore(subscribeLimits, readLimits);

  // "See Pro" links here, and this card arrives after the page has.
  const card = useRef(null);
  const ready = !plan.loading && offer !== undefined;
  useEffect(() => {
    if (ready && window.location.hash === "#plan") card.current?.scrollIntoView({ block: "center" });
  }, [ready]);

  // Activated by the webhook while this card was waiting: clear the "activating" note.
  const shownNote = isPro && note.tone === "pending" ? { tone: "success", text: "You're on Pro. Thanks!" } : note;

  if (!ready) return null;
  // Google Play requires its own billing for subscriptions bought inside an
  // app, so the app shows the plan but never sells it.
  const canBuy = isOnSale(offer) && !IN_APP;
  const price = canBuy ? formatMoney(offer.priceMinor, offer.currency || "INR") : "";
  if (!isPro && !canBuy && limits.length === 0) return null;

  const upgrade = async () => {
    setBusy("upgrade");
    setNote({ tone: "", text: "" });
    try {
      const outcome = await startPro(user, offer.priceMinor);
      setAgreeing(false);
      setAgreed(false);
      if (outcome === "paid") setNote({ tone: "pending", text: "Payment received. Activating Pro now. This takes a few seconds." });
    } catch (error) {
      setNote({ tone: "error", text: error.message });
    } finally {
      setBusy("");
    }
  };

  // The paid month is over and the renewal hasn't come through yet.
  const overdue = isPro && sub?.periodEnd < new Date();

  const cancel = async () => {
    const until = dateLabel(sub?.periodEnd) || "the end of this period";
    if (!window.confirm(overdue ? "Cancel Pro? Your latest payment hasn't come through, so it ends now." : `Cancel Pro? You keep it until ${until}, then move to Free.`)) return;
    setBusy("cancel");
    try {
      await cancelPro();
      setNote({ tone: "success", text: "Cancelled. Nothing more will be charged." });
    } catch (error) {
      setNote({ tone: "error", text: error.message });
    } finally {
      setBusy("");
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
          ? `Pro removes ads${limits.length ? " and every limit" : ""}. ${price} a month, cancel any time.`
          : null}
      >
        {canBuy && !isPro ? (
          agreeing ? null : (
            <button type="button" className="btn btn-primary" onClick={() => setAgreeing(true)} disabled={note.tone === "pending"}>
              Upgrade to Pro
            </button>
          )
        ) : sub && !sub.cancelAtPeriodEnd ? (
          <button type="button" className="btn" onClick={cancel} disabled={busy !== ""}>
            {busy === "cancel" ? "Cancelling…" : "Cancel Pro"}
          </button>
        ) : null}
      </SettingRow>

      {/* Someone's money: the whole price, that it repeats, and a tick they make themselves. */}
      {agreeing && canBuy && !isPro ? (
        <div className="plan-agree">
          <p>
            You pay <strong>{price} today, then {price} every month</strong> until you cancel. That&apos;s the full
            price, with any tax included. Cancel here any time.
          </p>
          <label className="consent-check">
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>I&apos;m 18 or over, and I agree to pay {price} every month until I cancel.</span>
          </label>
          <p className="panel-note">
            Under 18? A parent or guardian has to do this step. Read the <Link to="/pricing">refund rules</Link> and{" "}
            <Link to="/terms">Terms</Link>, which apply to this payment.
          </p>
          <div className="plan-agree-actions">
            <button type="button" className="btn btn-primary" onClick={upgrade} disabled={!agreed || busy !== ""}>
              {busy === "upgrade" ? "Opening checkout…" : `Pay ${price} a month`}
            </button>
            <button type="button" className="btn" onClick={() => setAgreeing(false)} disabled={busy !== ""}>Not now</button>
          </div>
        </div>
      ) : null}

      {used ? <p className="panel-note">You&apos;ve used {used}.</p> : null}

      {shownNote.text ? (
        <p className={`setting-status is-${shownNote.tone}`} role="status">{shownNote.text}</p>
      ) : null}
    </section>
  );
}

export default PlanCard;
