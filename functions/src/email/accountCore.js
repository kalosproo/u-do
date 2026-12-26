import { APP_URL, escape, layout, message } from "./layout.js";

/** The emails an account itself needs, from plain data, so they can be tested. */
const EMAILS = {
  // The confirm email of a brand new account is its welcome too, so signing up sends one email, not two.
  first: {
    art: "welcome",
    subject: "Welcome to U.Do. Confirm your email",
    title: "Welcome to U.Do.",
    intro: "Your tasks, habits, plans, study time and money now have one calm place. First, tell us this address is yours, so a forgotten password never costs you any of it.",
    label: "Confirm my email",
    ignore: "Didn't make a U.Do account? Ignore this email and nothing happens.",
  },
  confirm: {
    art: "confirm",
    subject: "Confirm your email for U.Do",
    title: "Confirm it's you.",
    intro: "Tell us this address is yours, so a forgotten password never costs you your tasks.",
    label: "Confirm my email",
    ignore: "Didn't make a U.Do account? Ignore this email and nothing happens.",
  },
  reset: {
    art: "reset",
    subject: "Reset your U.Do password",
    title: "Pick a new password.",
    intro: "Someone asked to reset the password for this U.Do account. If that was you, choose a new one here.",
    label: "Choose a new password",
    ignore: "Wasn't you? Ignore this email and your password stays the same.",
  },
};

/** What the app may ask for. "first" is the server's own choice. */
export const ACCOUNT_EMAILS = ["confirm", "reset"];

export const composeAccountEmail = (kind, link) => {
  const { art, subject, title, intro, label, ignore } = EMAILS[kind];
  const once = "The link works once, and only for a short while.";
  return {
    subject,
    text: [title, "", intro, "", `${label}: ${link}`, "", once, ignore].join("\n"),
    html: layout({
      art,
      preview: intro,
      title,
      intro,
      button: { label, url: link },
      footer: `${once} ${escape(ignore)}<br><br>Button not working? Copy this into your browser:<br><a href="${escape(link)}" style="color:#bababa;word-break:break-all">${escape(link)}</a>`,
    }),
  };
};

/** For an address that is already confirmed, which is every Google sign-up. */
export const composeWelcome = (name) => {
  const first = String(name || "").trim().split(/\s+/)[0];
  return message({
    art: "welcome",
    subject: "Welcome to U.Do",
    title: first ? `Welcome, ${first}.` : "Welcome to U.Do.",
    intro: "Your tasks, habits, plans, study time and money now have one calm place. Three small things to start with:",
    facts: [["Tasks", "Add one thing for today"], ["Habits", "Pick one to keep"], ["Focus", "Start a 25 minute timer"]],
    button: { label: "Open U.Do", url: `${APP_URL}/` },
    footer: "This is the only email you get for signing up. Summaries and reminders stay off until you turn them on.",
    more: { label: "What we do with your data", url: `${APP_URL}/privacy` },
  });
};

export const composeDeleted = ({ cancelled, paid }) => message({
  art: "deleted",
  subject: "Your U.Do account is deleted",
  title: "Your account is deleted.",
  intro: "As you asked, we've removed your account and everything in it: tasks, habits, plans, study time, money, profile and friends. We can't bring it back.",
  facts: [
    ...(cancelled ? [["Pro", "Cancelled, nothing more to pay"]] : []),
    ["Backups", "Gone within 7 days"],
    ...(paid ? [["Payment records", "Kept, as tax law requires"]] : []),
  ],
  footer: "Didn't delete it yourself? Then someone else was signed in as you: change the password on your email, and write to us.",
  more: { label: "Contact and privacy", url: `${APP_URL}/privacy` },
});
