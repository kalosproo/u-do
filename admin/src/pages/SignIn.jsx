import { useState } from "react";
import { Navigate } from "react-router-dom";
import {
  getMultiFactorResolver,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  TotpMultiFactorGenerator,
} from "firebase/auth";

import CodeInput from "../components/CodeInput.jsx";
import Gate from "../components/Gate.jsx";
import { auth } from "../services/firebase.js";
import { useAdminAuth } from "../hooks/useAdminAuth.js";
import { signInError } from "../utils/format.js";

const ADMIN_EMAILS = new Set([
  "muttukururahul@gmail.com",
  "haneeshvarma2006@gmail.com",
]);

// name+admin@ is the same person's separate admin account: see docs/ADMIN.md.
const allowed = (email) => ADMIN_EMAILS.has(email.trim().toLowerCase().replace("+admin@", "@"));

/**
 * Admin sign-in: email, password, then the code from an authenticator app.
 *
 * The email list only keeps strangers from trying. Access itself is the admin
 * claim plus the second factor, and firestore.rules and requireAdmin check both
 * on the token, so skipping this page gets nobody in.
 */
export default function SignIn() {
  const { status } = useAdminAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resolver, setResolver] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  // Signed in, whatever came of it: the console, the set-up, or why it said no.
  if (["ready", "setup", "denied"].includes(status)) return <Navigate to="/" replace />;

  // The code is accepted a moment before the role is known; it can't be sent twice.
  const waiting = busy || status === "loading";

  const run = async (work) => {
    if (waiting) return;
    setBusy(true);
    setError("");
    setNote("");
    try {
      if (!allowed(email)) throw new Error("This email isn't allowed into U.Do admin.");
      await work();
    } catch (cause) {
      if (cause?.code === "auth/multi-factor-auth-required") setResolver(getMultiFactorResolver(auth, cause));
      else setError(signInError(cause));
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = (event) => {
    event.preventDefault();
    run(() => signInWithEmailAndPassword(auth, email.trim(), password));
  };

  const submitCode = (event) => {
    event.preventDefault();
    const { code } = event.currentTarget.elements;
    // A refused code stays selected, so the next one types over it.
    run(() => resolver.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(resolver.hints[0].uid, code.value))).then(() => { code.focus(); code.select(); });
  };

  // Also how an account made with Google gets its first password.
  const reset = () =>
    run(async () => {
      await sendPasswordResetEmail(auth, email.trim());
      setNote("Check your email for a link to set your password.");
    });

  return (
    <Gate title={resolver ? "Now the code from your phone." : "U.Do admin."} onSubmit={resolver ? submitCode : submitPassword}>
      <p className="login-intro">{resolver ? "Open Google Authenticator and type the code for U.Do admin." : "Only for the people who run U.Do."}</p>

      {resolver ? (
        <CodeInput key="code" />
      ) : (
        <>
          <label className="field">
            <span>Email</span>
            <input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <div className="login-password">
            <label className="field">
              <span>Password</span>
              <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            <button type="button" className="login-link" disabled={busy || !email} onClick={reset}>Set or reset password</button>
          </div>
        </>
      )}

      {error ? <p className="page-error" role="alert">{error}</p> : null}
      {note ? <p className="login-note" role="status">{note}</p> : null}

      <button type="submit" className="btn btn-primary login-submit" aria-disabled={waiting}>
        {waiting && email ? "Checking…" : resolver ? "Sign in" : "Continue"}
      </button>
      {resolver ? (
        <button type="button" className="login-link" disabled={waiting} onClick={() => { setResolver(null); setError(""); }}>Start again</button>
      ) : null}
    </Gate>
  );
}
