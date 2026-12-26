# Admin access

Signing in to the admin console takes an email, a password and a 6-digit code from
Google Authenticator. The code is checked by Firebase, and `firestore.rules` and the
server refuse an admin whose sign-in didn't use one, whatever the page shows.
Closing the tab signs an admin out.

| Role | Can do |
|---|---|
| owner | Everything, including prices, Free limits and who is an admin |
| admin | Look at accounts, give free Pro, cancel a subscription, block an account |
| support | Look only |

## Set up once

1. **Firebase console → Authentication → Settings**: upgrade to *Firebase Authentication
   with Identity Platform*. Authenticator codes don't work without it. It is on for
   U.Do, on the free Spark plan, which allows 3,000 people signing in a day.
2. **Firebase console → Project settings → Service accounts → Generate new private key.**
   Keep the file outside this folder and delete it when you're done: whoever has it
   controls the whole project.
3. From this folder:

   ```sh
   npm install --prefix functions
   export GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/to/serviceAccount.json
   node scripts/admin-2fa.mjs on
   node scripts/bootstrap-admin.mjs <owner's email>
   node scripts/bootstrap-admin.mjs <admin's email> --role=admin
   ```

   Then compare the live rules with `firestore.rules` before deploying them
   (`firebase deploy --only firestore`): it replaces the whole live file.

   In Windows PowerShell the second line is
   `$env:GOOGLE_APPLICATION_CREDENTIALS="C:\path\to\serviceAccount.json"`.

Both people need a U.Do account first, and their email in `ADMIN_EMAILS` in
`admin/src/pages/SignIn.jsx`.

## The server

The admin site, reminders, emails and payments run on the Cloudflare Worker in
`worker/`, not on Firebase Functions, which need a paid plan. Vercel doesn't deploy it.
Cloudflare does, by itself, after every merge to `main`. The merge commit on GitHub shows
whether it worked. The connection is in Cloudflare → Workers & Pages → `udo-admin-api` →
Settings → Builds: branch `main`, root directory `worker`, deploy command
`npx wrangler deploy`, other branches off. Settings and secrets saved in the dashboard stay.

To deploy by hand instead:

```sh
cd worker
npm ci
npx wrangler login    # the Cloudflare account that runs U.Do
npm test
npm run deploy
```

It needs one secret, `GOOGLE_SERVICE_ACCOUNT` (the JSON key of
`udo-workers@u-do-0.iam.gserviceaccount.com`), stored once with
`npx wrangler secret put GOOGLE_SERVICE_ACCOUNT`. Without it, reminders don't run and
the admin site is read only. `npx wrangler secret list` shows whether it's there.

After a deploy, check: the admin site opens and lists users, Profile → **Send a test**
arrives, and the assistant answers. If something is wrong, revert the merge on GitHub,
rather than using Rollback in the dashboard, so the timers match the code.

To let someone else see the server, its logs and settings: Cloudflare → Workers &
Pages → `udo-admin-api` → **Invite**, access level **Editor**. `wrangler login` doesn't
work with access to a single Worker. To deploy as well, they need an API token: Manage
Account → **Account API Tokens**, limited to `udo-admin-api` with the Editor role, set as
`CLOUDFLARE_API_TOKEN` together with `CLOUDFLARE_ACCOUNT_ID`.

## First sign-in

1. Open the admin console and type your email. If you only ever used Google, press
   **Set or reset password** first and use the link in the email.
2. Sign in, press **Show the QR code**, scan it in Google Authenticator, type the code.
3. Sign in again with the new code. Do this straight after getting the role: until then,
   whoever knows the password could set up their own phone.

The code belongs to the whole account, so the U.Do app asks for it at login too. Use a
separate admin account to avoid that.

## A separate admin account

`name+admin@gmail.com` is a new account to Firebase, but its mail still arrives in
`name@gmail.com`. Only this one gets the admin role and the code. One admin at a time,
and in this order, so nobody is locked out:

1. In a private window, sign up on U.Do as `name+admin@gmail.com` with a new password,
   and open the link in the confirmation email.
2. `node scripts/bootstrap-admin.mjs name+admin@gmail.com` (add `--role=admin` if they
   aren't an owner).
3. Sign in to the admin site as `name+admin@gmail.com`, set up the authenticator, sign in
   again and check that Users and Settings open.
4. Only then take the role and the code off the everyday account:

   ```sh
   node scripts/bootstrap-admin.mjs name@gmail.com --revoke
   node scripts/admin-2fa.mjs reset name@gmail.com
   ```

5. Sign in to U.Do as `name@gmail.com`: no code. The admin site now refuses that address.

## Lost phone

```sh
node scripts/admin-2fa.mjs reset <email>
```

They set up a new phone at the next admin sign-in.

## Remove an admin

```sh
node scripts/bootstrap-admin.mjs <email> --revoke
```
