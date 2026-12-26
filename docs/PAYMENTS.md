# Payments (Pro via Razorpay)

Pro is **off until you switch it on**. Until all of the steps below are done,
the app shows no Plan card to Free accounts and the server refuses to start
a checkout — nothing can be charged by accident.

## How it works

1. Profile → **Upgrade to Pro** shows the full price, that it repeats, and a box
   to tick (18 or over, agrees to pay every month). Then it calls
   `createProSubscription`, which refuses without that agreement or if the price
   has changed, and keeps the agreement on `subscriptions/{id}`. The server
   creates a Razorpay subscription with the account's uid in `notes.uid`.
2. Razorpay Checkout opens in the browser and collects the payment.
3. Razorpay calls `razorpayWebhook`. The server checks the signature, then
   writes `subscriptions/{id}`, `billing/{uid}` and `payments/{id}`.
   **Only the webhook makes an account Pro** — never the browser.
4. Profile → **Cancel Pro** calls `cancelProSubscription`: Pro until the end
   of the paid period, then Free. The same goes for someone who cancels from
   their bank or UPI app. While a failed renewal is being retried, cancelling
   ends Pro at once, so the retry can't charge them.
5. Deleting an account cancels every subscription it has immediately, before any
   data is deleted. If Razorpay can't be reached, the deletion doesn't start.

Once a day `checkOverdue` asks Razorpay about up to seven people on Pro whose
paid time ended more than four days ago, in case a webhook never arrived. A payment from a
deleted account, or two subscriptions charging one account, shows up in the
admin console under Errors: check those for a refund.

Each webhook event id is recorded once in `webhookEvents` (type and outcome
only, never the payload), so Razorpay's retries are never applied twice.

## Switch it on

Do the list in [LEGAL.md](LEGAL.md) first.

1. **Razorpay → Settings → API keys**: generate a key pair.
2. **Razorpay → Settings → Webhooks**: add
   `https://udo-admin-api.udo-admin-worker.workers.dev/razorpayWebhook`,
   with a long random secret
   (at least 16 characters) and these events:
   `subscription.activated`, `subscription.charged`, `subscription.pending`,
   `subscription.halted`, `subscription.cancelled`, `subscription.completed`,
   `payment.failed`, `payment.captured`, `refund.processed`.
3. In the `worker` folder, signed in to the Cloudflare account that runs U.Do
   (`npx wrangler login`), store these. Each command asks for the value, which
   stays encrypted in Cloudflare and never goes in the repo or the app:

   ```sh
   npx wrangler secret put RAZORPAY_KEY_ID
   npx wrangler secret put RAZORPAY_KEY_SECRET
   npx wrangler secret put RAZORPAY_WEBHOOK_SECRET
   npx wrangler secret put PAYMENTS_ENABLED        # true
   ```

4. `npm run deploy` in `worker`, if the live server is older than this guide.
5. **Admin console → Plans**: fill in who sells Pro, type the price and save. Both
   show on the public `/pricing` page, and the price is refused until the seller
   details are complete. The server creates the
   matching Razorpay plan itself, so what the app shows and what Razorpay
   charges can't disagree. Don't create a plan by hand.

The Plan card appears for Free accounts as soon as step 5 is saved. Emptying
the price takes Pro off sale; people already subscribed keep it. A new price
applies to new customers only.

## Free limits

Also on **Admin console → Plans**. For now they are only shown, not enforced: the
server refuses **Stop Free accounts at these limits**. Without paid Firebase the
counts refresh every half hour, so someone who deleted a task to make room would
still be stopped. The assistant is the exception: it always
stops Free accounts at the 5 questions a month in `functions/src/schema/plans.js`.

## Managing one account

**Admin console → Users → pick an account** (admin or owner; support can only
look): give Pro free for 1 month, 3 months or a year, take it back, cancel a
subscription, or block sign-in. Each is written to the audit log. Refunds are
made in the Razorpay dashboard.

### Don't switch it off while people pay

Without `PAYMENTS_ENABLED` the server can't reach Razorpay, so nobody could cancel,
and an account with a live subscription can't be deleted. To stop selling, empty
the price on **Plans** instead.

## Test mode first

Use Razorpay **test** keys for steps 1–5, buy Pro with a test card, and watch
Profile flip to Pro once the webhook lands. Then cancel and check it says
"Pro until …". Switch to live keys only after that works (step 3 again),
then save the price once more on **Plans**: a Razorpay plan belongs to
the keys that made it.

## Android app

Google Play requires Play Billing for subscriptions bought inside an app.
The Plan card therefore never offers an upgrade inside the Android app (it
detects the `android-app://` referrer); people upgrade on the website, and
Pro then applies everywhere they sign in.

## Not verified here

- No real or test-mode Razorpay call has been made from this repo — the
  network to Razorpay isn't reachable from where this was built. The webhook
  handling, signature checks and deletion-cancel were tested with Razorpay
  and Firestore faked (`npm test` in `worker`).
- Checkout opening in a real browser is **UNVERIFIED** until step "Test mode
  first" above is done.
