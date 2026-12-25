# Admin access

Signing in to the admin console takes an email, a password and a 6-digit code from
Google Authenticator. The code is checked by Firebase, and `firestore.rules` and every
admin function refuse an admin whose sign-in didn't use one, whatever the page shows.
Closing the tab signs an admin out.

| Role | Can do |
|---|---|
| owner | Everything, including prices, Free limits and who is an admin |
| admin | Look at accounts, give free Pro, cancel a subscription, block an account |
| support | Look only |

## Set up once

1. **Firebase console → Authentication → Settings**: upgrade to *Firebase Authentication
   with Identity Platform*. Authenticator codes don't work without it. Google lists it as
   free up to 50,000 monthly users on the Blaze plan; check the price page first.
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
   firebase deploy --only firestore,functions
   ```

   In Windows PowerShell the second line is
   `$env:GOOGLE_APPLICATION_CREDENTIALS="C:\path\to\serviceAccount.json"`.

   If the deploy asks for a `RAZORPAY_…` value and there is no Razorpay account yet, type
   `none`: Pro stays off until real keys are set ([PAYMENTS.md](PAYMENTS.md)).

Both people need a U.Do account first, and their email in `ADMIN_EMAILS` in
`admin/src/pages/SignIn.jsx`.

## First sign-in

1. Open the admin console and type your email. If you only ever used Google, press
   **Set or reset password** first and use the link in the email.
2. Sign in, press **Show the QR code**, scan it in Google Authenticator, type the code.
3. Sign in again with the new code. Do this straight after getting the role: until then,
   whoever knows the password could set up their own phone.

The code belongs to the whole account, so the U.Do app asks for it at login too.

## Lost phone

```sh
node scripts/admin-2fa.mjs reset <email>
```

They set up a new phone at the next admin sign-in.

## Remove an admin

```sh
node scripts/bootstrap-admin.mjs <email> --revoke
```
