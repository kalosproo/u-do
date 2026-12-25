# Before taking money: legal and privacy checklist

Not legal advice. This was put together from law-firm and government summaries, not
the full text of each law. **Have a CA and a lawyer read it, the Terms and the
Privacy Policy before switching to live Razorpay keys.**

## Already in the app

- `/pricing`, readable signed out: full price, renewal, cancelling, refunds, seller,
  grievance officer, National Consumer Helpline.
- Pro can't go on sale until the seller details are filled in (admin → Plans).
- Before checkout: the full price, that it repeats, and an unticked box (18 or over,
  agrees to the monthly charge). The server refuses without it and keeps the record.
- Cancelling is one button in Profile → Plan. Free needs no card.
- Ads are requested as non-personalised for everyone, because many people are minors.
- Terms and Privacy cover refunds, rights, complaints and minors.

## Promises the text makes, which someone has to keep

- Answer a complaint within **48 hours**, send the person a copy of it, settle it
  within **one month**.
- Send an agreed refund within **7 working days** (Razorpay dashboard).
- Refund unused days if you block a paying account that didn't break the Terms.
- Tell people and the authorities if data is leaked.

## To do before live payments

- [ ] Seller's legal name, address, phone, email and grievance officer, in admin → Plans.
- [ ] Ask a CA about GST. Don't charge or show GST unless registered; if registered, fill
      in the GSTIN and send tax invoices.
- [ ] Do the dark-pattern check below and put its date in admin → Plans.
- [ ] Ask the lawyer what the yearly self-audit certificate must look like. The rules that
      start on **1 January 2027** don't say, as far as the summaries show.
- [ ] Ask the lawyer how to join the National Consumer Helpline's convergence programme,
      which the same rules ask for.
- [ ] Check in AdSense that ads really arrive non-personalised (`npa=1` in the ad request).

## To do before 13 May 2027 (DPDP Act's main duties)

- [ ] Under-18s: the Act wants a parent's **verifiable** consent, and no tracking or
      targeted ads. The app only says a parent has to agree. Either build a real parent
      check or make U.Do 18+. This is the biggest open risk.
- [ ] Decide with the lawyer whether friends' habit summaries and activity counts are
      "tracking" for a minor.
- [ ] Logs kept for at least a year, and a written plan for a data leak.

## Dark-pattern check (once a year)

Go through the app as a customer and answer no to each one. Fix any yes first.

1. False urgency: fake countdowns or "only 2 left".
2. Basket sneaking: anything added to what they pay without asking.
3. Confirm shaming: wording that makes them feel bad for saying no.
4. Forced action: having to buy or share something unrelated.
5. Subscription trap: cancelling is hidden, long, or harder than buying.
6. Interface interference: the "no" is hard to see.
7. Bait and switch: they get something other than what was offered.
8. Drip pricing: the price grows on the way to paying.
9. Disguised advertisement: an ad that looks like part of the app.
10. Nagging: asking again and again after a no.
11. Trick question: confusing wording or double negatives.
12. SaaS billing: charging again without them clearly knowing.
13. Rogue malware: fake warnings that push an install.

If you change the price, renewal or refund rules, update `PaymentTerms.jsx` and raise
`TERMS_VERSION` in `src/utils/consent.js`.
