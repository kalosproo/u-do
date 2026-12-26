import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiCheck, FiMinus } from "react-icons/fi";

import { PLANS } from "../../functions/src/schema/plans.js";
import { useAuth } from "../hooks/useAuth";
import { usePlan } from "../hooks/usePlan";
import { isOnSale } from "../hooks/useProPlan";
import { checkPro, startPro, waitForPro } from "../services/billing";
import { formatMoney } from "../utils/money";
import "../styles/pricing.css";

const FREE = [
  "Tasks, planner, habits, focus, money and friends",
  `${PLANS.free.limits.aiRequestsPerMonth} assistant questions a month`,
];
const PRO = ["Everything in Free", "No ads", "No monthly limit on the assistant: up to 30 questions an hour"];

const Perks = ({ items, children }) => (
  <ul className="plan-perks">
    {items.map((item) => (
      <li key={item}><FiCheck aria-hidden="true" /> {item}</li>
    ))}
    {children}
  </ul>
);

/**
 * Free and Pro side by side, and the one place Pro is bought. Whether someone
 * is on Pro always comes from billing/{uid}, which only the server writes.
 */
function Plans({ pro }) {
  const { user } = useAuth();
  const plan = usePlan();
  const [agreeing, setAgreeing] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  const isPro = plan.planId === "pro";
  const onSale = isOnSale(pro);
  const price = formatMoney(pro.priceMinor, pro.currency || "INR");

  // Paid, but the page closed before Pro came on, as when a UPI app takes over the phone.
  const unsettled = !isPro && plan.subscription?.status === "pending";
  useEffect(() => {
    if (unsettled) checkPro().catch(() => {});
  }, [unsettled]);

  const buy = async () => {
    setBusy(true);
    setNote(null);
    try {
      if (await startPro(user, pro.priceMinor) !== "paid") return;
      setAgreeing(false);
      setNote({ tone: "pending", text: "Payment received. Turning on Pro now. This takes a few seconds." });
      if (!(await waitForPro()))
        setNote({ tone: "pending", text: "Payment received, but Razorpay hasn't confirmed it yet. Pro turns on by itself when it does, so don't pay again." });
    } catch (error) {
      setNote({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  };

  let action;
  if (isPro) action = <Link to="/profile#plan" className="btn">Manage in Profile</Link>;
  else if (!onSale || note?.tone === "pending") action = null;
  else if (!user) action = <Link to="/login" className="btn btn-primary">Log in to get Pro</Link>;
  else action = <button type="button" className="btn btn-primary" onClick={() => setAgreeing(true)} disabled={plan.loading}>Get Pro</button>;

  return (
    <div className="plans">
      <section className="panel plan" aria-labelledby="plan-free">
        <h2 id="plan-free">Free</h2>
        <p className="plan-price"><strong>₹0</strong></p>
        <Perks items={FREE}><li><FiMinus aria-hidden="true" /> Shows ads</li></Perks>
        {user && !isPro && !plan.loading ? <p className="panel-note plan-foot">Your plan now</p> : null}
      </section>

      <section className="panel plan" aria-labelledby="plan-pro">
        <h2 id="plan-pro">Pro</h2>
        <p className="plan-price">{onSale ? <><strong>{price}</strong> a month, tax included</> : "Not on sale yet"}</p>
        {agreeing && onSale && !isPro ? (
          // Someone's money: the whole price, that it repeats, and a tick they make themselves.
          <div className="plan-agree">
            <p>
              You pay <strong>{price} today, then {price} every month</strong> until you cancel. That&apos;s the full
              price, with any tax included. Cancel any time in Profile.
            </p>
            <label className="consent-check">
              <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
              <span>I&apos;m 18 or over, and I agree to pay {price} every month until I cancel.</span>
            </label>
            <p className="panel-note">
              Under 18? A parent or guardian has to do this step. The refund rules below and
              the <Link to="/terms">Terms</Link> apply to this payment.
            </p>
            <div className="plan-agree-actions">
              <button type="button" className="btn btn-primary" onClick={buy} disabled={!agreed || busy}>
                {busy ? "Opening checkout…" : `Pay ${price} a month`}
              </button>
              <button type="button" className="btn" onClick={() => setAgreeing(false)} disabled={busy}>Not now</button>
            </div>
          </div>
        ) : (
          <>
            <Perks items={PRO} />
            <div className="plan-foot">
              {isPro ? <p className="plan-on" role="status">You&apos;re on Pro. Thank you.</p> : null}
              {action}
            </div>
          </>
        )}
        {note && !isPro ? <p className={`plan-note is-${note.tone}`} role="status">{note.text}</p> : null}
        {onSale && pro.testMode && !isPro ? <p className="panel-note">Test mode: only Razorpay&apos;s test cards work, and no real money is taken.</p> : null}
      </section>
    </div>
  );
}

export default Plans;
