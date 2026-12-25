import { useMemo, useState } from "react";
import { collection, query, where } from "firebase/firestore";

import ConnectionBadge from "../components/ConnectionBadge.jsx";
import { describe } from "../utils/errors.js";
import { db } from "../services/firebase.js";
import { updatePlans } from "../services/adminApi.js";
import { useAdminAuth } from "../hooks/useAdminAuth.js";
import { useCounts } from "../hooks/useCounts.js";
import { useLiveCollection } from "../hooks/useLiveCollection.js";
import { formatCount, formatMoney, readableError } from "../utils/format.js";
import { COUNTERS } from "../utils/counters.js";

// Friends are counted but never limited: see functions/src/schema/plans.js.
const LIMITS = COUNTERS.filter(({ field }) => field !== "friends");

const SELLER = [
  { field: "legalName", label: "Legal name", help: "The person or company the money goes to, as on the Razorpay account." },
  { field: "address", label: "Address" },
  { field: "phone", label: "Phone", type: "tel" },
  { field: "email", label: "Email", type: "email" },
  { field: "grievanceOfficer", label: "Grievance officer", help: "Who answers complaints. It can be you." },
  { field: "auditedOn", label: "Dark-pattern check done on", type: "date", help: "Go through the list in docs/LEGAL.md, then put the date here. Once a year." },
  { field: "gstin", label: "GSTIN", optional: true, help: "Only if you're registered for GST." },
];

/**
 * The Pro price, the Free limits, and whether those limits hold.
 *
 * Saving goes to the server, which makes the matching Razorpay plan and writes
 * the audit log. Next to each limit is how many accounts it would stop now, so
 * turning limits on is never a guess.
 */
export default function Plans() {
  const { role } = useAdminAuth();
  const plans = useLiveCollection(useMemo(() => (db ? collection(db, "planLimits") : null), []));
  const free = plans.docs.find((entry) => entry.id === "free");
  const pro = plans.docs.find((entry) => entry.id === "pro");
  const saved = JSON.stringify([free?.limits, free?.enforced, pro?.priceMinor, pro?.razorpayPlanId, pro?.seller]);
  const [result, setResult] = useState(null);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Plans</h1>
          <p className="page-note">What Pro costs, what Free includes, and whether Free stops at its limits.</p>
        </div>
        <div className="head-tools">
          <ConnectionBadge state={plans.status} />
        </div>
      </div>

      {plans.error ? <p className="notice">{describe(plans.error)}</p> : null}

      {free && pro ? (
        // Remounts when what is saved changes, so the form always starts from it.
        <PlanForm key={saved} free={free} pro={pro} owner={role === "owner"} result={result} onResult={setResult} />
      ) : plans.status !== "loading" && !plans.error ? (
        <section className="panel">
          <div className="empty">
            <strong>Plans not published</strong>
            Run <em>Seed plan limits</em> from Settings to publish the plan table.
          </div>
        </section>
      ) : null}
    </>
  );
}

function PlanForm({ free, pro, owner, result, onResult }) {
  const [price, setPrice] = useState(pro.priceMinor ? String(pro.priceMinor / 100) : "");
  const [limits, setLimits] = useState(() =>
    Object.fromEntries(LIMITS.map(({ field }) => [field, String(free.limits?.[field] ?? "")])));
  const [enforced, setEnforced] = useState(free.enforced === true);
  const [seller, setSeller] = useState(() => Object.fromEntries(SELLER.map(({ field }) => [field, pro.seller?.[field] || ""])));
  const [busy, setBusy] = useState(false);

  const over = useCounts(
    useMemo(() => {
      const out = {};
      LIMITS.forEach(({ field }) => {
        const cap = free.limits?.[field];
        if (db && typeof cap === "number") {
          out[field] = query(collection(db, "usageCounters"), where(`counters.${field}`, ">=", cap));
        }
      });
      return out;
    }, [free]),
    [JSON.stringify(free.limits)],
  );

  const onSale = Boolean(pro.priceMinor && pro.razorpayPlanId && pro.seller);
  const priceMinor = price === "" ? null : Math.round(Number(price) * 100);

  const save = async (event) => {
    event.preventDefault();

    const warnings = [
      priceMinor !== pro.priceMinor && (priceMinor === null
        ? "Pro goes off sale. People already subscribed keep it and keep being charged."
        : `New customers pay ${formatMoney({ amountMinor: priceMinor, currency: "INR" })} a month. People already subscribed keep the price they signed up at.`),
      enforced && free.enforced !== true &&
        "Free accounts at a limit can't add more until they upgrade. Nothing they already have is locked or deleted.",
    ].filter(Boolean);
    if (warnings.length && !window.confirm(warnings.join("\n\n"))) return;

    setBusy(true);
    try {
      const { testMode } = await updatePlans({
        priceMinor,
        enforced,
        seller,
        limits: Object.fromEntries(LIMITS.map(({ field }) => [field, limits[field] === "" ? null : Number(limits[field])])),
      });
      onResult({ ok: true, text: testMode ? "Saved. Razorpay is in test mode, so no real money is taken." : "Saved." });
    } catch (cause) {
      onResult({ ok: false, text: readableError(cause, "Couldn't save that.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save}>
      <fieldset className="plain-fieldset" disabled={!owner || busy}>
        <section className="panel">
          <header className="panel-head">
            <h2>Pro</h2>
            <span className="tag" data-plan={onSale ? "pro" : undefined}>{onSale ? "On sale" : "Not on sale"}</span>
          </header>
          <div className="panel-pad">
            {onSale && pro.testMode ? (
              <p className="notice">Razorpay is in test mode: anyone can get Pro with a test card. Use live keys before you tell people about it.</p>
            ) : null}
            <div className="setting">
              <div>
                <label htmlFor="pro-price"><strong>Price a month (₹)</strong></label>
                <p className="page-note">The full price people pay, tax included. Leave it empty to stop selling Pro.</p>
              </div>
              <input id="pro-price" type="number" min="1" max="10000" step="1" inputMode="numeric" value={price} onChange={(event) => setPrice(event.target.value)} />
            </div>
          </div>
        </section>

        <section className="panel">
          <header className="panel-head">
            <h2>Seller</h2>
          </header>
          <div className="panel-pad">
            <p className="page-note">Shown to everyone on the pricing page. The law wants it there before anyone pays, so Pro can&apos;t go on sale without it.</p>
            {SELLER.map(({ field, label, help, optional, type = "text" }) => (
              <div className="setting" key={field}>
                <div>
                  <label htmlFor={`seller-${field}`}><strong>{label}</strong></label>
                  {help ? <p className="page-note">{help}</p> : null}
                </div>
                <input
                  id={`seller-${field}`}
                  type={type}
                  maxLength={300}
                  required={price !== "" && !optional}
                  value={seller[field]}
                  onChange={(event) => setSeller((current) => ({ ...current, [field]: event.target.value }))}
                />
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <header className="panel-head">
            <h2>Free</h2>
            <span className="tag" data-plan={free.enforced ? "pro" : undefined}>{free.enforced ? "Limits on" : "Limits off"}</span>
          </header>
          <div className="panel-body">
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Limit</th>
                  <th>Free includes</th>
                  <th>Accounts at it</th>
                </tr>
              </thead>
              <tbody>
                {LIMITS.map(({ field, label }) => (
                  <tr key={field}>
                    <td>{label}</td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        max="100000"
                        step="1"
                        inputMode="numeric"
                        placeholder="No limit"
                        aria-label={`${label}, Free limit`}
                        value={limits[field]}
                        onChange={(event) => setLimits((current) => ({ ...current, [field]: event.target.value }))}
                      />
                    </td>
                    <td>
                      {over.errors[field]
                        ? <span title={describe(over.errors[field])}>—</span>
                        : typeof free.limits?.[field] !== "number"
                          ? "—"
                          : over.values[field] === undefined
                            ? "…"
                            : formatCount(over.values[field])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="panel-pad">
              <div className="setting">
                <div>
                  <label htmlFor="enforce-limits"><strong>Stop Free accounts at these limits</strong></label>
                  <p className="page-note">Off, limits are only counted. Pro never has limits. Needs a Pro price, so people can upgrade.</p>
                </div>
                <input id="enforce-limits" type="checkbox" checked={enforced} onChange={(event) => setEnforced(event.target.checked)} />
              </div>
            </div>
          </div>
          <footer className="panel-foot">
            <p className="page-note" style={{ margin: 0 }}>
              Accounts at a limit or past it, which can&apos;t add more once limits are on. Monthly ones count each account&apos;s most recent month.
            </p>
          </footer>
        </section>
        <button type="submit" className="button">{busy ? "Saving…" : "Save"}</button>
        {result ? <p className={result.ok ? "page-note" : "notice"} role="status">{result.text}</p> : null}
      </fieldset>
      {owner ? null : <p className="page-note">Only an owner can change plans.</p>}
    </form>
  );
}
