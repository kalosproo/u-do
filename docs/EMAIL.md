# Email

One design for every email, sent through [Resend](https://resend.com):

| Email | When | Until it's switched on |
| --- | --- | --- |
| Welcome | someone signs up. With Google it just says hello; with a password it also asks them to confirm the address, so they get one email, not two | Firebase sends its plain confirm email |
| Confirm your email | someone asks for the link again | Firebase sends its plain one |
| Reset your password | from the login page or Profile → Security | Firebase sends its plain one |
| Account deleted | someone deletes their account | nothing is sent |
| Pro started, with the receipt | the first payment | nothing is sent |
| Receipt | every renewal | nothing is sent |
| Payment didn't go through | a renewal fails and Razorpay will retry | nothing is sent |
| Pro stopped | every retry failed | nothing is sent |
| Pro cancelled | they, or an admin, cancel; says until when they keep Pro | nothing is sent |
| Pro ended | the time they paid for is over | nothing is sent |
| Refund on its way | a refund made in Razorpay goes through | nothing is sent |
| Morning summary | each morning, if they opted in | nothing is sent, and the card is hidden |
| Monthly report | on the 1st, if they opted in | nothing is sent, and the card is hidden |

The look is in `functions/src/email/layout.js`. The moving pictures are GIFs in
`public/email/`, because mail apps run no code and most ignore CSS animation.
They load from the live site, so **merge and let Vercel deploy before the
Worker**, or the first emails arrive with a gap at the top.

If Resend is down or refuses, the app asks Firebase for its plain confirm or
reset email instead. The same happens past three account emails to one address in
fifteen minutes, past eighty emails in a day overall (`reserve` in
`worker/mail.js`; Resend's free plan stops at a hundred, and receipts use the
rest), and when someone asks a third time. The admin console still uses
Firebase's plain emails.

The emails about Pro only go to confirmed addresses, because they say what was
paid. They follow Razorpay's webhook, so they need the events listed in
[PAYMENTS.md](PAYMENTS.md). Razorpay sends customers its own notices as well. A
failed send is logged and never undoes a payment, a cancellation or a deletion.

## While Firebase's plain emails are in use

They call the app "project-368334460810" until it has a name. In the Firebase
console: Project settings → General → **Public-facing name** → `U.Do`.

## Rules the two summaries follow

- Only to people who switched it on (Profile → Reminders and email).
- Only to confirmed addresses (or Google sign-ins).
- Only on days with something on. Never an empty email.
- At most once a day, from the time each person picked, in their time zone.
  Three people are sent every ten minutes, for up to three hours.
- Every email has a one-tap unsubscribe that works without signing in, plus
  the `List-Unsubscribe` header, so Gmail and Apple Mail show their own button.

## Switch it on

1. Create a Resend account and **verify a domain** you own (Resend → Domains).
   Email from an unverified domain lands in spam or is refused.
2. Create an API key (Resend → API Keys).
3. In the `worker` folder, signed in to the Cloudflare account that runs U.Do
   (`npx wrangler login`), store each of these. Each command asks for the value:

   ```sh
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put EMAIL_LINK_SECRET   # any long random string, 16+ characters
   npx wrangler secret put EMAIL_FROM          # U.Do <hello@your-domain.com>
   npx wrangler secret put EMAIL_ENABLED       # true
   ```

4. In Vercel, add `VITE_CUSTOM_EMAIL` = `true` to the U.Do project and redeploy.
   From here on, account emails use the design.
5. In Firestore, create the document **`appConfig/email`** with
   `enabled: true`. The two summaries appear in Profile → Reminders and email.

To stop every email at once: `npx wrangler secret delete EMAIL_ENABLED`.

## Not verified here

No real email has been sent from this repo — Resend isn't reachable from where
it was built. What goes in each email, who gets it, the limits, the sending
window and the unsubscribe link are tested (`npm test`,
`npm test` in `worker`); how it looks in Gmail, Outlook and the rest is not.
