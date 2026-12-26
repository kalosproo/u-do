import { useState } from "react";
import { multiFactor, sendEmailVerification, TotpMultiFactorGenerator } from "firebase/auth";
import qrcode from "qrcode-generator";

import { useAdminAuth } from "../hooks/useAdminAuth.js";
import { signInError } from "../utils/format.js";
import CodeInput from "./CodeInput.jsx";
import Gate from "./Gate.jsx";

/** Drawn here, in the browser: whoever sees this picture can make the codes. */
const qrImage = (text) => {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createDataURL(5, 20);
};

/**
 * An admin without an authenticator app gets this screen and nothing else.
 * Finishing it signs them out, so the first real sign-in proves the code works.
 */
export default function TwoStepSetup() {
  const { user, signOut } = useAdminAuth();
  const [secret, setSecret] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (work) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      if (cause?.code === "auth/unverified-email") {
        await sendEmailVerification(user).catch(() => {});
        setError("Confirm your email first. We've sent you a link: open it, then sign in here again.");
      } else setError(signInError(cause));
    } finally {
      setBusy(false);
    }
  };

  const start = () => run(async () => setSecret(await TotpMultiFactorGenerator.generateSecret(await multiFactor(user).getSession())));

  const finish = (event) => {
    event.preventDefault();
    const { code } = event.currentTarget.elements;
    run(async () => {
      await multiFactor(user).enroll(TotpMultiFactorGenerator.assertionForEnrollment(secret, code.value), "Authenticator app");
      await signOut();
    }).then(() => { code.focus(); code.select(); });
  };

  const link = secret?.generateQrCodeUrl(user.email, "U.Do admin");

  return (
    <Gate title="Set up Google Authenticator." onSubmit={finish}>
      <p className="login-intro">Admin access needs a code from your phone every time you sign in. This account will also ask for it in the U.Do app.</p>

      {error ? <p className="page-error" role="alert">{error}</p> : null}

      {secret ? (
        <>
          <p>1. In Google Authenticator, tap + and scan this.</p>
          <img className="qr" src={qrImage(link)} alt="QR code for Google Authenticator" />
          <p className="panel-note">
            On this phone already? <a className="login-link" href={link}>Open it in the app</a>, or type this key: <code>{secret.secretKey}</code>
          </p>
          <p>2. Type the code it shows.</p>
          <CodeInput />
          <button type="submit" className="btn btn-primary login-submit" aria-disabled={busy}>{busy ? "Checking…" : "Turn on and sign in again"}</button>
        </>
      ) : (
        <button type="button" className="btn btn-primary login-submit" aria-disabled={busy} onClick={start}>{busy ? "Starting…" : "Show the QR code"}</button>
      )}
      <button type="button" className="login-link" disabled={busy} onClick={signOut}>Sign out</button>
    </Gate>
  );
}
