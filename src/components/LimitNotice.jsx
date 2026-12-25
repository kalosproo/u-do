import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { FiX } from "react-icons/fi";

import { IN_APP } from "../app/inApp";
import { followLimits, LIMIT_EVENT } from "../services/planLimits";

/** Follows the account's limits, and says so when one stops something, on any page. */
function LimitNotice({ user }) {
  const [message, setMessage] = useState("");
  const uid = user?.uid;

  useEffect(() => (uid ? followLimits(uid) : undefined), [uid]);

  useEffect(() => {
    const show = (event) => setMessage(event.detail);
    window.addEventListener(LIMIT_EVENT, show);
    return () => window.removeEventListener(LIMIT_EVENT, show);
  }, []);

  if (!message) return null;
  const close = () => setMessage("");

  // On the body, like the policy notice, or that one would cover it.
  return createPortal(
    <div className="toast" role="alert">
      <span className="toast-text">
        <strong>You&apos;ve reached a Free limit</strong>
        <span>{message}</span>
      </span>
      {/* Google Play doesn't let an app point to a purchase made elsewhere. */}
      {IN_APP ? null : (
        <Link to="/profile#plan" className="btn btn-primary" onClick={close}>See Pro</Link>
      )}
      <button type="button" className="btn btn-icon" onClick={close} aria-label="Close">
        <FiX />
      </button>
    </div>,
    document.body,
  );
}

export default LimitNotice;
