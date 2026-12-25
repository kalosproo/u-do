import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { IN_APP } from "../app/inApp";
import { useAuth } from "../hooks/useAuth";
import { usePlan } from "../hooks/usePlan";
import { cancelPro, readProOffer, startPro } from "../services/billing";
import { readLimits, subscribeLimits } from "../services/planLimits";
import { formatMoney } from "../utils/money";
import SettingRow from "./SettingRow";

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
  const [offer, setOffer] = useState(undefined);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState({ tone: "", text: "" });

  useEffect(() => {
    let live = true;
    readProOffer()
      .then((value) => live && setOffer(value))
      .catch(() => live && setOffer(null));
    return () => {
      live = false;
    };
  }, []);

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
  const canBuy = Boolean(offer) && !IN_APP;
  if (!isPro && !canBuy && limits.length === 0) return null;

  const upgrade = async () => {
    setBusy("upgrade");
    setNote({ tone: "", text: "" });
    try {
      const outcome = await startPro(user);
      if (outcome === "paid") setNote({ tone: "pending", text: "Payment received. Activating Pro now. This takes a few seconds." });
    } catch (error) {
      setNote({ tone: "error", text: error.message });
    } finally {
      setBusy("");
    }
  };

  const cancel = async () => {
    const until = dateLabel(sub?.periodEnd);
    if (!window.confirm(`Cancel Pro? You keep it${until ? ` until ${until}` : " until the end of this period"}, then move to Free.`)) return;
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
          ? `Pro removes ads${limits.length ? " and every limit" : ""}. ${formatMoney(offer.priceMinor, offer.currency)} a month, cancel any time.`
          : null}
      >
        {canBuy && !isPro ? (
          <button type="button" className="btn btn-primary" onClick={upgrade} disabled={busy !== "" || note.tone === "pending"}>
            {busy === "upgrade" ? "Opening checkout…" : "Upgrade to Pro"}
          </button>
        ) : sub && !sub.cancelAtPeriodEnd ? (
          <button type="button" className="btn" onClick={cancel} disabled={busy !== ""}>
            {busy === "cancel" ? "Cancelling…" : "Cancel Pro"}
          </button>
        ) : null}
      </SettingRow>

      {used ? <p className="panel-note">You&apos;ve used {used}.</p> : null}

      {shownNote.text ? (
        <p className={`setting-status is-${shownNote.tone}`} role="status">{shownNote.text}</p>
      ) : null}
    </section>
  );
}

export default PlanCard;
