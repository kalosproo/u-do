import { Fragment, useState } from "react";

import SettingRow from "../../../src/components/SettingRow.jsx";
import { useAdminAuth } from "../hooks/useAdminAuth.js";
import { backfillBilling, seedPlanLimits, workerOrigin } from "../services/adminApi.js";
import { readableError, words } from "../utils/format.js";

const ACTIONS = [
  {
    id: "seed",
    label: "Seed plan limits",
    run: seedPlanLimits,
    describe: "Publishes the Free and Pro plans. Safe to run again: your Pro price is kept.",
    done: (result) => `Published ${result?.planIds?.join(", ") || "plans"}.`,
  },
  {
    id: "backfill",
    label: "Backfill billing",
    run: backfillBilling,
    describe:
      "Adds accounts made before the admin existed, so they show up in the counts. Changes nothing that's already there.",
    done: (result) => `Scanned ${result?.scanned ?? 0} accounts, created ${result?.created ?? 0} records.`,
  },
];

/**
 * Who you are, what this console is connected to, and the owner-only
 * maintenance actions. Each action is written to the audit log by the server
 * in the same call that performs it.
 */
export default function Settings() {
  const { user, role } = useAdminAuth();
  const [busy, setBusy] = useState("");
  const [results, setResults] = useState({});
  const owner = role === "owner";

  const run = async (action) => {
    if (!window.confirm(`${action.label}?\n\n${action.describe}`)) return;
    setBusy(action.id);
    try {
      const result = await action.run({});
      setResults((prev) => ({ ...prev, [action.id]: { ok: true, text: action.done(result) } }));
    } catch (error) {
      setResults((prev) => ({ ...prev, [action.id]: { ok: false, text: readableError(error, "That failed.") } }));
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="page-sub">{workerOrigin ? "Your access and project details." : "Your access, and two jobs for an owner."}</p>
        </div>
      </div>

      <div className="columns">
        <section className="panel">
          <header className="panel-head">
            <h2 className="panel-title">You</h2>
          </header>
          <dl className="facts">
            <div className="wide"><dt>Signed in as</dt><dd>{user?.email || "—"}</dd></div>
            <div><dt>Role</dt><dd>{words(role) || "—"}</dd></div>
            <div><dt>Project</dt><dd><code>{import.meta.env.VITE_FIREBASE_PROJECT_ID || "—"}</code></dd></div>
            <div><dt>Build</dt><dd>{words(import.meta.env.MODE)}</dd></div>
          </dl>
          <p className="panel-note panel-foot">{workerOrigin
            ? "Read-only mode. Sign in again if your role changes."
            : "Only an owner can change who gets in. Sign in again after a change."}</p>
        </section>

        <section className="panel settings">
          <header className="panel-head">
            <h2 className="panel-title">Maintenance</h2>
          </header>
          {owner || workerOrigin ? null : <p className="panel-note">These need the owner role.</p>}
          {workerOrigin ? (
            <p className="panel-note">Publishing plan limits and backfilling billing records are unavailable in read-only mode.</p>
          ) : ACTIONS.map((action) => (
            <Fragment key={action.id}>
              <SettingRow label={action.label} help={action.describe}>
                <button type="button" className="btn" onClick={() => run(action)} disabled={!owner || busy !== ""}>
                  {busy === action.id ? "Running…" : "Run"}
                </button>
              </SettingRow>
              {results[action.id] ? (
                <p className={results[action.id].ok ? "login-note" : "page-error"} role="status">{results[action.id].text}</p>
              ) : null}
            </Fragment>
          ))}
        </section>
      </div>
    </>
  );
}
