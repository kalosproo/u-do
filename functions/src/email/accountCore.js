import { escape, layout } from "./layout.js";

/** The two emails an account itself needs, from plain data, so they can be tested. */
const EMAILS = {
  confirm: {
    subject: "Confirm your email for U.Do",
    title: "Confirm it's you.",
    intro: "Tell us this address is yours, so a forgotten password never costs you your tasks.",
    label: "Confirm my email",
    ignore: "Didn't make a U.Do account? Ignore this email and nothing happens.",
  },
  reset: {
    subject: "Reset your U.Do password",
    title: "Pick a new password.",
    intro: "Someone asked to reset the password for this U.Do account. If that was you, choose a new one here.",
    label: "Choose a new password",
    ignore: "Wasn't you? Ignore this email and your password stays the same.",
  },
};

export const ACCOUNT_EMAILS = Object.keys(EMAILS);

export const composeAccountEmail = (kind, link) => {
  const { subject, title, intro, label, ignore } = EMAILS[kind];
  const once = "The link works once, and only for a short while.";
  return {
    subject,
    text: [title, "", intro, "", `${label}: ${link}`, "", once, ignore].join("\n"),
    html: layout({
      art: kind,
      preview: intro,
      title,
      intro,
      button: { label, url: link },
      footer: `${once} ${escape(ignore)}<br><br>Button not working? Copy this into your browser:<br><a href="${escape(link)}" style="color:#bababa;word-break:break-all">${escape(link)}</a>`,
    }),
  };
};
