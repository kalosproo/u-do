import { useState } from "react";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { IN_APP } from "../app/inApp";
import BrandLogo from "../components/BrandLogo";
import { auth, googleProvider } from "../services/firebase";
import { recordConsent } from "../services/consent";
import { authorizeAttempt } from "../services/authGuard";
import { sendVerification } from "../services/verification";
import { sendPasswordReset, withCode } from "../services/account";
import AgreementReader from "../components/legal/AgreementReader";
import "../styles/login.css";

const MIN_PASSWORD_LENGTH = 6;

const normalizeEmail = (value) => value.trim().toLowerCase();

/**
 * Worded the same whether or not the address has an account, so the form
 * cannot be used to find out who is signed up.
 */
const RESET_SENT =
  "If an account uses that email, a reset link is on its way. Check your spam folder too.";

const isEmail = (value) => {
  const normalized = normalizeEmail(value);
  const [, domain = ""] = normalized.split("@");
  return normalized.includes("@") && domain.includes(".");
};


const validate = (email, password) => {
  if (!isEmail(email)) return "Enter a valid email address.";
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password needs at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  return "";
};

/** Firebase error codes are not for reading aloud. */
const describeAuthError = (error) => {
  switch (error?.code) {
    case "auth/popup-blocked":
    case "auth/operation-not-supported-in-this-environment":
      return "Google sign-in couldn't open a popup. Open U.Do in your regular browser, allow popups for this site, and try again.";
    case "auth/unauthorized-domain":
    case "auth/operation-not-allowed":
      return "Google sign-in is unavailable on this site. Use your email and password or reset your password.";
    case "auth/account-exists-with-different-credential":
    case "auth/credential-already-in-use":
      return "This email already uses another sign-in method. Use your existing email and password or reset your password.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match an account.";
    case "auth/invalid-verification-code":
      return "That authenticator code isn't right. Try again with the newest one.";
    // A password signup cannot hide that an address is taken — the account
    // was not created, and that is the answer. What it can avoid is saying so
    // outright, and the attempt is rate-limited like a login, so the form is
    // not a fast way to check a list of addresses.
    case "auth/email-already-in-use":
      return "Couldn't create an account with that email. If it's yours, log in or reset your password.";
    case "auth/weak-password":
      return `Password needs at least ${MIN_PASSWORD_LENGTH} characters.`;
    case "auth/invalid-email":
      return "Enter a valid email address.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network problem. Check your connection.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "";
    default:
      return "Something went wrong. Please try again.";
  }
};

function Login() {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [searchParams] = useSearchParams();
  // The landing page's "Get started" opens the signup tab directly.
  const [isSignup, setIsSignup] = useState(() => searchParams.get("mode") === "signup");
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [isReset, setIsReset] = useState(false);
  const [notice, setNotice] = useState("");

  const requestReset = async () => {
    if (!isEmail(email)) {
      setError("Enter the email you signed up with.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const formattedEmail = normalizeEmail(email);
      // Counted like a login: an open reset form is a free way to flood
      // someone's inbox otherwise.
      await authorizeAttempt({ email: formattedEmail, mode: "reset" });
      await sendPasswordReset(formattedEmail);
      setNotice(RESET_SENT);
    } catch (resetError) {
      if (resetError?.code === "auth/user-not-found") {
        setNotice(RESET_SENT);
      } else {
        setError(resetError?.policyCode ? resetError.message : describeAuthError(resetError));
      }
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    const validationError = validate(email, password);

    if (validationError) {
      setError(validationError);
      return;
    }

    if (isSignup && !agreed) {
      setError("Please read and accept the Terms and Privacy Policy to create an account.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const formattedEmail = normalizeEmail(email);

      // Before Firebase sees a credential at all, so a guessing run is
      // counted and stopped rather than merely failing one attempt at a time.
      await authorizeAttempt({
        email: formattedEmail,
        mode: isSignup ? "signup" : "login",
      });

      if (isSignup) {
        const created = await createUserWithEmailAndPassword(auth, formattedEmail, password);
        // Recorded after the account exists, because the record is keyed by uid
        // and the rules only accept it from the account it describes.
        await recordConsent(created.user.uid, "signup");
        // Best effort, and not waited for: the account exists either way, and
        // the banner in the app offers to send it again.
        sendVerification(created.user).catch(() => {});
      } else {
        await withCode(signInWithEmailAndPassword(auth, formattedEmail, password));
      }

      navigate("/", { replace: true });
    } catch (authError) {
      setError(authError?.policyCode ? authError.message : describeAuthError(authError));
    } finally {
      setBusy(false);
    }
  };

  const googleLogin = async () => {
    if (isSignup && !agreed) {
      setError("Please read and accept the Terms and Privacy Policy to create an account.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      await authorizeAttempt({ email: "", mode: "google" });

      const result = await withCode(signInWithPopup(auth, googleProvider));

      // Google is a signup path as much as a login one, and there is no flag on
      // the result that reliably separates the two across providers. Recording
      // on the signup tab only is enough: an existing account that skips this
      // is caught by the consent gate on its next load.
      if (isSignup) await recordConsent(result.user.uid, "signup-google");

      navigate("/", { replace: true });
    } catch (authError) {
      setError(authError?.policyCode ? authError.message : describeAuthError(authError));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (signup) => {
    setIsSignup(signup);
    setIsReset(false);
    setError("");
    setNotice("");
    setAgreed(false);
  };

  const showReset = (on) => {
    setIsReset(on);
    setError("");
    setNotice("");
  };

  const line = isReset
    ? "Set a new password and carry on."
    : isSignup
      ? "Start with one thing you want to get done."
      : "Pick up where you left off.";

  return (
    <main className="login">
      <div className="login-view">
        <Link to="/" className="login-home" aria-label="U.Do, back to the front page">
          <BrandLogo />
        </Link>
        <h1 key={line}>{line}</h1>
      </div>

      <div className="login-sheet">
        {isReset ? (
          <div className="login-form">
            <p className="login-intro">
              Enter your email and we&apos;ll send you a link to set a new password.
            </p>

            <label className="field">
              <span>Email</span>
              <input
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") requestReset();
                }}
              />
            </label>

            {error ? <p className="page-error" role="alert">{error}</p> : null}
            {notice ? <p className="login-note" role="status">{notice}</p> : null}

            <button type="button" className="btn btn-primary login-submit" onClick={requestReset} disabled={busy}>
              {busy ? "Please wait…" : "Send reset link"}
            </button>

            <button type="button" className="login-link" onClick={() => showReset(false)}>
              Back to log in
            </button>
          </div>
        ) : (
          <div className="login-form">
            <div className="login-tabs" role="tablist" aria-label="Log in or sign up">
              <button
                type="button"
                role="tab"
                aria-selected={!isSignup}
                onClick={() => switchMode(false)}
              >
                Log in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isSignup}
                onClick={() => switchMode(true)}
              >
                Sign up
              </button>
            </div>

            {/* Google refuses sign-ins from inside an app's pages. */}
            {IN_APP ? (
              isSignup ? null : (
                <p className="login-or">
                  Usually sign in with Google? Enter that email and tap “Forgot password” once to set a password. It opens the same account.
                </p>
              )
            ) : (
              <>
                <button type="button" className="btn login-google" onClick={googleLogin} disabled={busy}>
                  Continue with Google
                </button>

                <p className="login-or">or use your email</p>
              </>
            )}

            <label className="field">
              <span>Email</span>
              <input
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>

            <div className="login-password">
              <label className="field">
                <span>Password</span>
                <input
                  type="password"
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submit();
                  }}
                />
              </label>
              {!isSignup ? (
                <button type="button" className="login-link" onClick={() => showReset(true)}>
                  Forgot password?
                </button>
              ) : null}
            </div>

            {isSignup ? <AgreementReader checked={agreed} onChange={setAgreed} /> : null}

            {error ? <p className="page-error" role="alert">{error}</p> : null}

            <button
              type="button"
              className="btn btn-primary login-submit"
              onClick={submit}
              disabled={busy || (isSignup && !agreed)}
            >
              {busy ? "Please wait…" : isSignup ? "Create account" : "Log in"}
            </button>
          </div>
        )}
      </div>
    </main>
  );
}

export default Login;
