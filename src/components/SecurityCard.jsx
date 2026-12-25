import { useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../hooks/useAuth";
import { sendPasswordReset, signOutEverywhere, usesPassword } from "../services/account";
import SettingRow from "./SettingRow";

const when = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })
    : "Not known";
};

/**
 * What protects this account, and the two controls that matter if it's at
 * risk: a new password and ending every other session. Nothing here is
 * stored by U.Do: it is read straight from the signed-in Firebase user.
 */
function SecurityCard() {
  const { user } = useAuth();
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState({ tone: "", text: "" });

  if (!user) return null;

  const password = usesPassword(user);

  const reset = async () => {
    setBusy("reset");
    try {
      await sendPasswordReset(user.email);
      setNote({ tone: "success", text: `Sent a link to ${user.email} to set a new password.` });
    } catch (error) {
      setNote({ tone: "error", text: error?.code === "auth/too-many-requests" ? "Too many requests. Try again in a few minutes." : "Couldn't send the link. Try again." });
    } finally {
      setBusy("");
    }
  };

  const everywhere = async () => {
    if (!window.confirm("Sign out of U.Do on every device, including this one?\n\nOther devices lose access within an hour.")) return;
    setBusy("everywhere");
    try {
      await signOutEverywhere();
      // Signed out here too; the auth listener takes it from here.
    } catch (error) {
      setNote({ tone: "error", text: error.message });
      setBusy("");
    }
  };

  return (
    <>
      <dl className="facts">
        <div>
          <dt>Signed in with</dt>
          <dd>{password ? "Email and password" : "Google"}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>{user.emailVerified ? "Confirmed" : "Not confirmed"}</dd>
        </div>
        <div>
          <dt>Last sign-in</dt>
          <dd>{when(user.metadata?.lastSignInTime)}</dd>
        </div>
        <div>
          <dt>Account created</dt>
          <dd>{when(user.metadata?.creationTime)}</dd>
        </div>
      </dl>

      <SettingRow
        label="Password"
        help={
          password
            ? "Change it if you've used it anywhere else or think someone knows it. U.Do will never ask for it by email or message."
            : "Your password, two-step verification and picture are managed by your Google account. U.Do will never ask for your password by email or message."
        }
      >
        {password ? (
          <button type="button" className="btn" onClick={reset} disabled={busy !== ""}>
            {busy === "reset" ? "Sending…" : "Change password"}
          </button>
        ) : null}
      </SettingRow>

      <SettingRow
        label="Every device"
        help="If you didn't sign in somewhere, sign out everywhere, then change your password."
      >
        <button type="button" className="btn" onClick={everywhere} disabled={busy !== ""}>
          {busy === "everywhere" ? "Signing out…" : "Sign out everywhere"}
        </button>
      </SettingRow>

      {note.text ? <p className={`setting-status is-${note.tone}`} role="status">{note.text}</p> : null}

      <p className="settings-links">
        <Link to="/terms">Terms of Service</Link>
        <Link to="/privacy">Privacy Policy</Link>
        <Link to="/pricing">Pricing, refunds and contact</Link>
      </p>
    </>
  );
}

export default SecurityCard;
