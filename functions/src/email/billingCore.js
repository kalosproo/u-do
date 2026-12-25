import { APP_URL, message } from "./layout.js";

/**
 * Every email about paying for Pro, from plain data. Each says only what has
 * already happened, because these are the ones people check against their bank.
 */

const money = (minor, currency = "INR") => new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(minor / 100);
const day = (ms) => new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" }).format(ms);

const PLAN = { label: "Open my plan", url: `${APP_URL}/profile` };
const HELP = { label: "Pricing, refunds and contact", url: `${APP_URL}/pricing` };
const SAFE = "Everything you've added is still there.";

const until = (ms, label = "Pro until") => (ms ? [[label, day(ms)]] : []);

/** Amount, dates and the payment's own number, leaving out whatever isn't known. */
const receipt = ({ amountMinor, currency, paidAtMs, renewsAtMs, paymentId }) => [
  amountMinor ? ["Paid", money(amountMinor, currency)] : null,
  paidAtMs ? ["Date", day(paidAtMs)] : null,
  renewsAtMs ? ["Renews", day(renewsAtMs)] : null,
  paymentId ? ["Payment ID", paymentId] : null,
].filter(Boolean);

const EMAILS = {
  started: (data) => ({
    art: "pro",
    subject: "You're on U.Do Pro",
    title: "You're on Pro.",
    intro: "Your payment went through. No ads and no limits from here. Thank you for backing U.Do.",
    facts: receipt(data),
    footer: "Pro renews every month at this price until you cancel, which you can do any time in Profile → Plan.",
  }),
  renewed: (data) => ({
    art: "receipt",
    subject: "Your U.Do Pro receipt",
    title: "Payment received.",
    intro: "Thank you. Pro carries on for another month, and there's nothing you need to do.",
    facts: receipt(data),
    footer: "Pro renews every month until you cancel, which you can do any time in Profile → Plan.",
  }),
  retrying: () => ({
    art: "failed",
    subject: "Your U.Do Pro payment didn't go through",
    title: "That payment didn't go through.",
    intro: "We couldn't take this month's payment for Pro. Razorpay will usually try again over the next few days, and you keep Pro while it does. Worth checking:",
    facts: [["Your bank account", "Has enough money in it"], ["Your card", "Hasn't expired"]],
    footer: "Rather stop? Cancel in Profile → Plan. We never ask for card details, a PIN or an OTP by email.",
  }),
  stopped: ({ keepUntilMs }) => ({
    art: "failed",
    subject: "Your U.Do Pro subscription has stopped",
    title: "Your subscription has stopped.",
    intro: `We tried a few times and couldn't take the payment for Pro. ${SAFE}`,
    facts: until(keepUntilMs, "You still have Pro until"),
    footer: "Want it back? Start Pro again in Profile → Plan. We never ask for card details, a PIN or an OTP by email.",
  }),
  cancelled: ({ keepUntilMs }) => ({
    art: "ended",
    subject: "Your U.Do Pro is cancelled",
    title: "Pro is cancelled.",
    intro: "You won't be charged again, and you keep Pro for the time you've already paid for.",
    facts: until(keepUntilMs),
    footer: "Didn't ask for this? Write to us and we'll put it right.",
  }),
  ended: ({ keepUntilMs }) => ({
    art: "ended",
    subject: "Your U.Do Pro subscription has ended",
    title: "Your subscription has ended.",
    intro: `Pro won't be charged again. ${SAFE}`,
    facts: until(keepUntilMs, "You still have Pro until"),
    footer: "Miss it? Start Pro again any time in Profile → Plan.",
  }),
  refunded: ({ amountMinor, currency, paymentId }) => ({
    art: "receipt",
    subject: "Your U.Do refund is on its way",
    title: "Your refund is on its way.",
    intro: "We've sent it back to the way you paid. Your bank decides how long it takes to show.",
    facts: [amountMinor ? ["Refund", money(amountMinor, currency)] : null, paymentId ? ["For payment", paymentId] : null].filter(Boolean),
    footer: "Not there after a week or so? Give your bank the payment ID, or write to us.",
  }),
};

export const BILLING_EMAILS = Object.keys(EMAILS);

export const composeBillingEmail = (kind, data = {}) => message({ button: PLAN, more: HELP, ...EMAILS[kind](data) });
