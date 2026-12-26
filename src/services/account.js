import {
  EmailAuthProvider,
  getMultiFactorResolver,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signOut,
  TotpMultiFactorGenerator,
} from "firebase/auth";

import { sendAccountEmail } from "./accountEmail";
import { auth, googleProvider } from "./firebase";

let confirmedUser;

async function accountAction(name, user) {
  if (!user || auth.currentUser !== user) throw new Error("Sign in again.");
  const emulator = import.meta.env.VITE_USE_EMULATORS === "true";
  const web = import.meta.env.MODE !== "app" && window.location.hostname === "u-do-sigma.vercel.app";
  const base = emulator ? "http://127.0.0.1:5001/u-do-0/us-central1/"
    : web ? "/api/" : "https://udo-admin-api.udo-admin-worker.workers.dev/";
  const deleting = name === "deleteMyAccount";
  const token = await user.getIdToken(deleting);
  const signal = AbortSignal.timeout(300_000);
  for (let batch = 0; batch < 100; batch++) {
    if (auth.currentUser !== user) throw new Error("Account changed. Please sign in again.");
    const response = await fetch(base + name, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      credentials: "omit",
      redirect: "error",
      signal,
      body: JSON.stringify(emulator ? { data: {} } : deleting ? { confirm: "DELETE" } : {}),
    });
    const data = await response.json();
    if (deleting && response.status === 202 && data?.pending === true) continue;
    if (response.ok && (emulator ? data?.result : data)?.ok === true) return;
    throw new Error((emulator ? data?.error?.message : data?.error) || "Account request failed. Try again.");
  }
  throw new Error("Deletion is incomplete. Please confirm again to resume.");
}

/**
 * Deleting the account, from the browser's side.
 *
 * The work happens on the server — most of what has to go is unreachable by
 * the person who owns it. What belongs here is proving, freshly, that the
 * person at the keyboard is the account holder.
 *
 * The server rejects any token whose auth_time is older than five minutes, so
 * this is not decoration: without a real re-authentication the call fails.
 * A signed-in laptop left open should not be two clicks away from destroying
 * somebody's year of tasks.
 */

/**
 * Finishes a sign-in that also needs a code. Admins turn that on in the admin
 * console and it covers the whole account; nobody else ever sees the question.
 */
export const withCode = (signingIn) =>
  signingIn.catch((error) => {
    if (error?.code !== "auth/multi-factor-auth-required") throw error;
    const resolver = getMultiFactorResolver(auth, error);
    const code = window.prompt("Type the 6-digit code from your authenticator app")?.trim();
    if (!code) throw Object.assign(new Error("Sign-in needs the code."), { code: "auth/invalid-verification-code" });
    return resolver.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(resolver.hints[0].uid, code));
  });

/** True when the account signed in with a password rather than a provider. */
export const usesPassword = (user) =>
  (user?.providerData || []).some((entry) => entry.providerId === "password");

/**
 * Re-authenticates in whichever way this account can.
 *
 * Returns nothing on success and throws a readable error otherwise. A password
 * account needs its password; a Google account needs the popup again.
 */
export const reauthenticate = async ({ password } = {}) => {
  confirmedUser = null;
  const user = auth.currentUser;
  if (!user) throw new Error("You're not signed in.");

  try {
    if (usesPassword(user)) {
      if (!password) throw new Error("Enter your password to confirm.");
      await withCode(reauthenticateWithCredential(
        user,
        EmailAuthProvider.credential(user.email, password),
      ));
    } else {
      await withCode(reauthenticateWithPopup(user, googleProvider));
    }
    if (user !== auth.currentUser) throw new Error("Account changed. Confirm again.");
    confirmedUser = user;
  } catch (error) {
    switch (error?.code) {
      case "auth/wrong-password":
      case "auth/invalid-credential":
        throw new Error("That password isn't right.");
      case "auth/invalid-verification-code":
        throw new Error("That authenticator code isn't right. Try the newest one.");
      case "auth/too-many-requests":
        throw new Error("Too many attempts. Wait a few minutes and try again.");
      case "auth/popup-closed-by-user":
      case "auth/cancelled-popup-request":
        throw new Error("Confirmation was cancelled.");
      case "auth/user-mismatch":
        throw new Error("That account doesn't match the one you're signed in as.");
      default:
        throw new Error(error?.message || "Couldn't confirm it's you.");
    }
  }
};

/** Whether this account will be asked for a password or a Google popup. */
export const reauthMethod = () => (usesPassword(auth.currentUser) ? "password" : "google");

/**
 * Deletes the account and everything attached to it.
 *
 * Signs out afterwards regardless: the Auth record is gone by then, and
 * leaving a dead session in place means every subsequent read fails in a way
 * that looks like a bug rather than like a deletion.
 */
export const deleteAccount = async () => {
  const user = confirmedUser;
  confirmedUser = null;

  try {
    await accountAction("deleteMyAccount", user);
  } catch (error) {
    if (error?.code === "functions/failed-precondition") {
      throw new Error("Please confirm it's you again — that took too long.");
    }
    throw new Error(
      error?.message || "Your account could not be deleted. Try again, or email us.",
    );
  }

  if (user === auth.currentUser) await signOut(auth).catch(() => {});
};

/**
 * Sends the reset email, bringing the person back to the login page once the
 * new password is set. A preview deployment's domain may not be on the
 * project's authorized list, so a rejected return address falls back to
 * Firebase's own confirmation page rather than failing the reset.
 */
export const sendPasswordReset = async (email) => {
  if (await sendAccountEmail("reset", email)) return;
  try {
    await sendPasswordResetEmail(auth, email, { url: `${window.location.origin}/login` });
  } catch (error) {
    if (error?.code !== "auth/unauthorized-continue-uri" && error?.code !== "auth/invalid-continue-uri") {
      throw error;
    }
    await sendPasswordResetEmail(auth, email);
  }
};

/**
 * Ends every session this account has, then this one. Other devices lose
 * access within the hour, when their current token runs out.
 */
export const signOutEverywhere = async () => {
  const user = auth.currentUser;
  try {
    await accountAction("signOutEverywhere", user);
  } catch (error) {
    throw new Error(error?.message || "Couldn't sign out other devices.");
  }
  if (user === auth.currentUser) await signOut(auth).catch(() => {});
};
