import { Navigate } from "react-router-dom";

import { useAdminAuth } from "../hooks/useAdminAuth.js";
import Gate from "./Gate.jsx";
import Loading from "./Loading.jsx";
import TwoStepSetup from "./TwoStepSetup.jsx";

/**
 * The client-side gate. It keeps someone without the claim from seeing the
 * shell, but it is not what protects the data — Firestore rules and the admin
 * callables do that, and they would refuse a request from this browser even if
 * this component were bypassed entirely.
 */
export default function RequireAdmin({ children }) {
  const { status, error, signOut } = useAdminAuth();

  if (status === "loading") return <Loading>Checking access…</Loading>;

  if (status === "anonymous") {
    return <Navigate to="/sign-in" replace />;
  }

  if (status === "setup") return <TwoStepSetup />;

  if (status === "denied") {
    return (
      <Gate title="No admin access.">
        <p className="page-error">{error || "This account does not have admin access."}</p>
        <p className="login-intro">Ask an owner to give you access, then sign in again.</p>
        <button type="button" className="btn login-submit" onClick={signOut}>Sign out</button>
      </Gate>
    );
  }

  return children;
}
