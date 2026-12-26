import { Fragment, useState } from "react";

import SettingRow from "../../../src/components/SettingRow.jsx";
import { useAdminAuth } from "../hooks/useAdminAuth.js";
import { backfillBilling, moveDatabase, restoreDatabase, seedPlanLimits } from "../services/adminApi.js";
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
      "Adds accounts made before the admin existed, so they show up in Users and the counts. Changes nothing that's already there.",
    done: (result) => `Scanned ${result?.scanned ?? 0} accounts, created ${result?.created ?? 0} records.`,
  },
  {
    id: "copy-database",
    label: "Copy to the new database",
    run: moveDatabase("copy"),
    describe:
      "Copies everything from Firebase to U.Do's own database and replaces any earlier copy. Firebase isn't changed, and the app keeps using it until the switch.",
    done: (result) => `Copied ${result.read} records.`,
  },
  {
    id: "check-database",
    label: "Check the copy",
    run: moveDatabase("check"),
    describe: "Compares every record in Firebase with the copy. Changes nothing.",
    done: ({ read, stored, different, paused }) => different || read !== stored
      ? `Not the same: ${different} records differ, and there are ${read} in Firebase and ${stored} in the copy. Copy again.`
      : `All ${read} records match. ${paused ? "Switch within the hour." : "Saving isn't paused, so this was a rehearsal."}`,
  },
  {
    id: "copy-back",
    label: "Go back to Firebase",
    run: moveDatabase("back"),
    describe:
      "Only after the switch, with saving paused. Makes Firebase the same as U.Do's own database, so nothing saved since is lost when you switch back.",
    done: ({ stored }) => `Firebase has all ${stored} records. Check the copy, then switch back.`,
  },
  {
    id: "restore",
    label: "Restore an earlier time",
    run: restoreDatabase,
    ask: "Your date and time, like 2026-12-31 21:30, or the code from an earlier restore to undo it:",
    describe:
      "Only after the switch. Puts everyone's data back as it was, up to 29 days ago. Everything saved since then is removed.",
    done: ({ undo, removed }) => `${removed === null
      ? "Restored, but accounts deleted since then may be back. Undo it and try again."
      : `Restored. ${removed} accounts deleted since then were removed again.`} To undo it, restore this code: ${undo}`,
  },
];

/**
 * Who you are, what this console is connected to, and the owner-only
 * maintenance actions. Each action is written to the audit log by the server
 * in the same call that performs it.
 */
export default function Settings() {
  const { user, role, readOnly } = useAdminAuth();
  const [busy, setBusy] = useState("");
  const [results, setResults] = useState({});
  const owner = role === "owner";

  const run = async (action) => {
    const answer = action.ask
      ? window.prompt(`${action.label}?\n\n${action.describe}\n\n${action.ask}`)
      : window.confirm(`${action.label}?\n\n${action.describe}`);
    if (!answer) return;
    setBusy(action.id);
    try {
      const result = await action.run(action.ask ? answer : {});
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
          <p className="page-sub">{readOnly ? "Your access and project details." : "Your access, and jobs for an owner."}</p>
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
          <p className="panel-note panel-foot">{readOnly
            ? "Read-only mode. Sign in again if your role changes."
            : "Only an owner can change who gets in. Sign in again after a change."}</p>
        </section>

        <section className="panel settings">
          <header className="panel-head">
            <h2 className="panel-title">Maintenance</h2>
          </header>
          {owner || readOnly ? null : <p className="panel-note">These need the owner role.</p>}
          {readOnly ? (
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
