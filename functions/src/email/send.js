import { defineSecret, defineString } from "firebase-functions/params";

import { logServerError } from "../errors/report.js";

export const RESEND_API_KEY = defineSecret("RESEND_API_KEY");
const EMAIL_FROM = defineString("EMAIL_FROM", { default: "" });

/** An address its owner has confirmed, on an account that isn't blocked. */
export const deliverable = (account) =>
  Boolean(account?.email) &&
  !account.disabled &&
  (account.emailVerified || (account.providerData || []).some((p) => p.providerId === "google.com"));

/** False until there's a Resend key and a sender on a verified domain. */
export const canSend = () => Boolean(RESEND_API_KEY.value() && EMAIL_FROM.value());

export const sendEmail = async ({ to, subject, html, text, unsubscribe }) => {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    // Someone may be waiting on the other side of this.
    signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${RESEND_API_KEY.value()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: EMAIL_FROM.value(),
      to: [to],
      subject,
      html,
      text,
      headers: unsubscribe
        ? { "List-Unsubscribe": `<${unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
        : undefined,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Resend ${response.status}: ${detail.slice(0, 200)}`);
  }
};

/** For news about something already done: a failure is logged, and never undoes it. */
export const notify = async (to, email) => {
  if (!to || !canSend()) return;
  try {
    await sendEmail({ to, ...email });
  } catch (error) {
    await logServerError("notify", error);
  }
};
