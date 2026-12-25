# Payments (Pro via Razorpay)

Pro is **off until you switch it on**. Until all of the steps below are done,
the app shows no Plan card to Free accounts and the functions refuse to start
a checkout — nothing can be charged by accident.

## How it works

1. Profile → **Upgrade to Pro** shows the full price, that it repeats, and a box
   to tick (18 or over, agrees to pay every month). Then it calls
   `createProSubscription`, which refuses without that agreement or if the price
   has changed, and keeps the agreement on `subscriptions/{id}`. The server
   creates a Razorpay subscription with the account's uid in `notes.uid`.
2. Razorpay Checkout opens in the browser and collects the payment.
3. Razorpay calls `razorpayWebhook`. The function checks the signature, then
   writes `subscriptions/{id}`, `billing/{uid}` and `payments/{id}`.
   **Only the webhook makes an account Pro** — never the browser.
4. Profile → **Cancel Pro** calls `cancelProSubscription`: Pro until the end
   of the paid period, then Free. The same goes for someone who cancels from
   their bank or UPI app. While a failed renewal is being retried, cancelling
   ends Pro at once, so the retry can't charge them.
5. Deleting an account cancels every subscription it has immediately, before any
   data is deleted. If Razorpay can't be reached, the deletion doesn't start.

Once a day `checkOverduePro` asks Razorpay about anyone on Pro whose paid time
ended more than four days ago, in case a webhook never arrived. A payment from a
deleted account, or two subscriptions charging one account, shows up in the
admin console under Errors: check those for a refund.

Each webhook event id is recorded once in `webhookEvents` (type and outcome
only, never the payload), so Razorpay's retries are never applied twice.

## Switch it on

Do the list in [LEGAL.md](LEGAL.md) first.

1. **Razorpay → Settings → API keys**: generate a key pair.
2. **Razorpay → Settings → Webhooks**: add
   `https://<region>-<project>.cloudfunctions.net/razorpayWebhook`
   (the URL `firebase deploy` prints), with a long random secret
   (at least 16 characters) and these events:
   `subscription.activated`, `subscription.charged`, `subscription.pending`,
   `subscription.halted`, `subscription.cancelled`, `subscription.completed`,
   `payment.failed`, `payment.captured`, `refund.processed`.
3. Store the three secrets — they live in Secret Manager, never in the repo
   or the app:

   ```sh
   firebase functions:secrets:set RAZORPAY_KEY_ID
   firebase functions:secrets:set RAZORPAY_KEY_SECRET
   firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET
   ```

4. `firebase deploy --only firestore,functions`
5. **Admin console → Plans**: fill in who sells Pro, type the price and save. Both
   show on the public `/pricing` page, and the price is refused until the seller
   details are complete. The server creates the
   matching Razorpay plan itself, so what the app shows and what Razorpay
   charges can't disagree. Don't create a plan by hand.

The Plan card appears for Free accounts as soon as step 5 is saved. Emptying
the price takes Pro off sale; people already subscribed keep it. A new price
applies to new customers only.

## Free limits

Also on **Admin console → Plans**. Limits are only counted until **Stop Free
accounts at these limits** is on, which needs a Pro price. Then a Free account
at a limit can't add more until it upgrades or, for monthly limits, until next
month. Everything already there stays readable, editable and deletable. The
rules in `firestore.rules` and the assistant function enforce it, not the app.
The counts follow a change by a second or two, so a quick burst can end
slightly over.

## Managing one account

**Admin console → Users → pick an account** (admin or owner; support can only
look): give Pro free for 1 month, 3 months or a year, take it back, cancel a
subscription, or block sign-in. Each is written to the audit log. Refunds are
made in the Razorpay dashboard.

### Deploying before you sell Pro

`firebase deploy` asks for every secret a function declares. If you're not
selling yet, enter `none` for all three. That is safe: no checkout starts
without step 5, and the webhook refuses everything while its secret is
shorter than 16 characters.

## Test mode first

Use Razorpay **test** keys for steps 1–5, buy Pro with a test card, and watch
Profile flip to Pro once the webhook lands. Then cancel and check it says
"Pro until …". Switch to live keys only after that works, deploy the functions
again, then save the price once more on **Plans**: a Razorpay plan belongs to
the keys that made it.

## Android app

Google Play requires Play Billing for subscriptions bought inside an app.
The Plan card therefore never offers an upgrade inside the Android app (it
detects the `android-app://` referrer); people upgrade on the website, and
Pro then applies everywhere they sign in.

## Not verified here

- No real or test-mode Razorpay call has been made from this repo — the
  network to Razorpay isn't reachable from where this was built. The webhook
  handling, signature checks and deletion-cancel were tested against the
  Firestore emulator with Razorpay faked (`npm run test:functions`).
- Checkout opening in a real browser is **UNVERIFIED** until step "Test mode
  first" above is done.
