# Email

Four emails, one design, sent through [Resend](https://resend.com):

| Email | When | Until it's switched on |
| --- | --- | --- |
| Confirm your email | someone signs up, or asks for it again | Firebase sends its plain one |
| Reset your password | from the login page or Profile → Security | Firebase sends its plain one |
| Morning summary | each morning, if they opted in | nothing is sent, and the card is hidden |
| Monthly report | on the 1st, if they opted in | nothing is sent, and the card is hidden |

The look is in `functions/src/email/layout.js`. The moving pictures are GIFs in
`public/email/`, because mail apps run no code and most ignore CSS animation.
They load from the live site, so **merge and let Vercel deploy before the
functions**, or the first emails arrive with a gap at the top.

If Resend is ever down or refuses, the app asks Firebase for its plain email
instead, so nobody is locked out. At most five account emails go to one address
in fifteen minutes. The admin console still uses Firebase's plain emails.

## While Firebase's plain emails are in use

They call the app "project-368334460810" until it has a name. In the Firebase
console: Project settings → General → **Public-facing name** → `U.Do`.

## Rules the two summaries follow

- Only to people who switched it on (Profile → Morning email).
- Only to confirmed addresses (or Google sign-ins).
- Only on days with something on. Never an empty email.
- At most once a day, at the time each person picked, in their time zone.
- Every email has a one-tap unsubscribe that works without signing in, plus
  the `List-Unsubscribe` header, so Gmail and Apple Mail show their own button.

## Switch it on

1. Create a Resend account and **verify a domain** you own (Resend → Domains).
   Email from an unverified domain lands in spam or is refused.
2. Create an API key (Resend → API Keys).
3. Set the secrets and the sender:

   ```sh
   firebase functions:secrets:set RESEND_API_KEY
   firebase functions:secrets:set EMAIL_LINK_SECRET   # any long random string, 16+ characters
   ```

   and put the sender in `functions/.env`:

   ```
   EMAIL_FROM=U.Do <hello@your-domain.com>
   ```

4. `firebase deploy --only firestore,functions`
   From here on, account emails use the design.
5. In Firestore, create the document **`appConfig/email`** with
   `enabled: true`. The Morning email card appears in Profile.

Not selling email yet but want to deploy? When deploy asks for the two
secrets, enter `none`. Nothing is sent while `EMAIL_FROM` is empty or the link
secret is shorter than 16 characters.

## Not verified here

No real email has been sent from this repo — Resend isn't reachable from where
it was built. What goes in each email, who gets it, the limits, the sending
window and the unsubscribe link are tested (`npm test`,
`npm run test:functions`); how it looks in Gmail, Outlook and the rest is not.
