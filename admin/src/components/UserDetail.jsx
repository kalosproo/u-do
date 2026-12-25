import { useEffect, useState } from "react";

import { useAdminAuth } from "../hooks/useAdminAuth.js";
import { cancelUserSubscription, getAdminUserDetail, setUserDisabled, setUserPlan } from "../services/adminApi.js";
import {
  formatDate,
  formatMoney,
  readableError,
  timeAgo,
} from "../utils/format.js";

const LIMIT_LABEL = {
  tasksActive: "Active tasks",
  habits: "Habits",
  friends: "Friends",
  financeEntriesPerMonth: "Finance entries",
  plannerEventsPerMonth: "Planner events",
  aiRequestsPerMonth: "AI requests",
};

/**
 * One account, in the only detail an operator is allowed.
 *
 * getAdminUserDetail returns counts and status. Task titles, expense rows,
 * friend messages and AI prompts live under users/{uid}, which no admin path
 * reads and which the rules refuse to admins as firmly as to anyone else. So
 * this shows that someone used 12 finance entries, and there is no view
 * anywhere in this console that could show what they were.
 */
export default function UserDetail({ uid, onChanged }) {
  // Counts up after an action, so the account is read again.
  const [version, setVersion] = useState(0);
  // The settled result carries the uid it belongs to. Deriving the view from
  // that comparison — rather than clearing state when the selection changes —
  // keeps every setState inside an async callback, and has the better
  // behaviour anyway: switching accounts shows "Loading", never the previous
  // account's numbers under the new account's name.
  const [settled, setSettled] = useState({ uid: null, detail: null, error: null });

  useEffect(() => {
    if (!uid) return undefined;

    let cancelled = false;

    getAdminUserDetail({ uid })
      .then((data) => {
        if (cancelled) return;
        setSettled({ uid, detail: data, error: null });
        onChanged?.({ uid, planId: data.billing?.planId || "free", disabled: data.account.disabled });
      })
      .catch((cause) => {
        if (!cancelled) {
          setSettled({
            uid,
            detail: null,
            error: readableError(cause, "Could not load that account."),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [uid, version, onChanged]);

  const current = settled.uid === uid ? settled : null;
  const detail = current?.detail ?? null;
  const error = current?.error ?? null;
  const loading = Boolean(uid) && !current;

  if (!uid) {
    return (
      <section className="panel">
        <header className="panel-head">
          <h2>Account</h2>
        </header>
        <div className="panel-body">
          <div className="empty">
            <strong>Nothing selected</strong>
            Pick an account on the left to see its plan, usage and payment history.
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="panel">
      <header className="panel-head">
        <h2>{detail?.account.displayName || detail?.account.email || "Account"}</h2>
        {detail?.account.disabled ? <span className="tag" data-tone="bad">Disabled</span> : null}
      </header>

      <div className="panel-body">
        {loading ? <p className="page-note panel-pad">Loading…</p> : null}
        {error ? <p className="notice">{error}</p> : null}

        {detail ? (
          <>
            <dl className="facts">
              <Fact label="UID" value={<code>{detail.account.uid}</code>} />
              <Fact label="Email" value={detail.account.email || "—"} />
              <Fact label="Signed in with" value={providerLabel(detail.account.providers)} />
              <Fact label="Joined" value={formatDate(detail.account.createdAt)} />
              <Fact
                label="Last sign-in"
                value={detail.account.lastSignInAt ? timeAgo(detail.account.lastSignInAt) : "never"}
              />
              <Fact label="Plan" value={detail.billing?.planId === "pro" ? "Pro" : "Free"} />
              <Fact
                label="Subscription"
                value={detail.billing?.subscriptionStatus || "none"}
              />
              <Fact label="Friends" value={detail.friendsCount} />
            </dl>

            <Actions key={uid} uid={uid} detail={detail} onDone={() => setVersion((n) => n + 1)} />

            <div className="panel-sub">
              <h3>Usage this month</h3>
              <dl className="facts">
                {Object.entries(detail.usage.counters).map(([key, value]) => (
                  <Fact key={key} label={LIMIT_LABEL[key] || key} value={value} />
                ))}
              </dl>
              <p className="page-note panel-pad">
                Last active {detail.usage.lastActiveAt ? timeAgo(detail.usage.lastActiveAt) : "never"}
                {detail.usage.monthKey ? ` · counters for ${detail.usage.monthKey}` : ""}
              </p>
            </div>

            <div className="panel-sub">
              <h3>Subscriptions</h3>
              {detail.subscriptions.length === 0 ? (
                <p className="page-note panel-pad">None recorded.</p>
              ) : (
                detail.subscriptions.map((entry) => (
                  <div className="row" key={entry.id}>
                    <span className="row-main">
                      {entry.status}
                      <span className="row-id"> · {entry.provider || "unknown"}</span>
                    </span>
                    <span className="row-time">{formatDate(entry.createdAt)}</span>
                  </div>
                ))
              )}
            </div>

            <div className="panel-sub">
              <h3>Payments</h3>
              {detail.payments.length === 0 ? (
                <p className="page-note panel-pad">None recorded.</p>
              ) : (
                detail.payments.map((entry) => (
                  <div className="row" key={entry.id}>
                    <span className="row-main">
                      {formatMoney({
                        amountMinor: entry.amountMinor,
                        currency: entry.currency,
                      })}
                      <span className="row-id"> · {entry.status}</span>
                    </span>
                    <span className="row-time">{formatDate(entry.createdAt)}</span>
                  </div>
                ))
              )}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}

/** What an admin can do to this account. The server checks the role again and logs each one. */
function Actions({ uid, detail, onDone }) {
  const { user, role } = useAdminAuth();
  const [months, setMonths] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (role !== "owner" && role !== "admin") return null;

  const name = detail.account.email || "this account";
  const { billing } = detail;
  const given = billing?.grantedProUntil;
  const { disabled } = detail.account;

  const act = async (question, run) => {
    if (!window.confirm(question)) return;
    setBusy(true);
    setError("");
    try {
      await run();
      onDone();
    } catch (cause) {
      setError(readableError(cause, "That didn't work."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel-sub">
      <h3>Manage</h3>
      <div className="panel-pad">
        <div className="setting">
          <div>
            <strong>Free Pro</strong>
            <p className="page-note">{given ? `Has it until ${formatDate(given)}. Giving it again starts from today.` : "Pro without paying, until it runs out."}</p>
          </div>
          <div className="setting-tools">
            <select value={months} onChange={(event) => setMonths(event.target.value)} aria-label="How long" disabled={busy}>
              <option value="1">1 month</option>
              <option value="3">3 months</option>
              <option value="12">1 year</option>
            </select>
            <button type="button" className="button" disabled={busy} onClick={() => act(`Give ${name} Pro for free?`, () => setUserPlan({ uid, months: Number(months) }))}>
              Give Pro
            </button>
            {given ? (
              <button type="button" className="button" data-variant="quiet" disabled={busy} onClick={() => act(`Take free Pro away from ${name}?`, () => setUserPlan({ uid, months: 0 }))}>
                Remove
              </button>
            ) : null}
          </div>
        </div>

        {billing?.subscriptionStatus === "active" ? (
          <div className="setting">
            <div>
              <strong>Subscription</strong>
              <p className="page-note">
                {billing.cancelAtPeriodEnd ? `Cancelled. Pro until ${formatDate(billing.currentPeriodEnd)}.` : `Renews ${formatDate(billing.currentPeriodEnd)}.`}
              </p>
            </div>
            {billing.cancelAtPeriodEnd ? null : (
              <button type="button" className="button" data-variant="quiet" disabled={busy} onClick={() => act(`Cancel the subscription of ${name}? They keep Pro for the time they've paid for.`, () => cancelUserSubscription({ uid }))}>
                Cancel
              </button>
            )}
          </div>
        ) : null}

        {uid === user?.uid ? null : (
          <div className="setting">
            <div>
              <strong>{disabled ? "Blocked" : "Block"}</strong>
              <p className="page-note">{disabled ? "They can't sign in. Their data is still there." : "Stops them signing in and cancels any subscription. Nothing is deleted."}</p>
            </div>
            <button
              type="button"
              className="button"
              data-variant="quiet"
              disabled={busy}
              onClick={() => act(
                disabled ? `Let ${name} sign in again?` : `Block ${name}? They're signed out within an hour, and any subscription ends now. If they didn't break the Terms, refund the days they lose in Razorpay.`,
                () => setUserDisabled({ uid, disabled: !disabled }),
              )}
            >
              {disabled ? "Unblock" : "Block"}
            </button>
          </div>
        )}
        {error ? <p className="notice" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}

function Fact({ label, value }) {
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const providerLabel = (providers = []) => {
  if (providers.length === 0) return "—";
  return providers
    .map((id) => (id === "google.com" ? "Google" : id === "password" ? "Email" : id))
    .join(", ");
};
