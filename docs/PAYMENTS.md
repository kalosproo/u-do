# Payments (Pro via Razorpay)

Pro is **off until you switch it on**. Until all of the steps below are done,
the app offers Pro nowhere and the server refuses to start
a checkout — nothing can be charged by accident.

## How it works

1. `/pricing` shows Free and Pro side by side. Free accounts reach it from **Get Pro**
   in the menu (only with live keys), Profile → Plan, and the note about a limit.
   **Get Pro** there shows the full price, that it repeats, and a box
   to tick (18 or over, agrees to pay every month). Then it calls
   `createProSubscription`, which refuses without that agreement or if the price
   has changed, and keeps the agreement on `subscriptions/{id}`. The server
   creates a Razorpay subscription with the account's uid in `notes.uid`.
2. Razorpay Checkout opens in the browser and collects the payment.
3. Razorpay calls `razorpayWebhook`. The server checks the signature, then
   writes `subscriptions/{id}`, `billing/{uid}` and `payments/{id}`.
   In case that is late or lost, the page also calls `confirmProSubscription`
   after paying, and again if someone comes back to `/pricing` mid-way: the
   server asks Razorpay itself. **Only Razorpay's word makes an account Pro**,
   never the browser's.
4. Profile → **Cancel Pro** calls `cancelProSubscription`: Pro until the end
   of the paid period, then Free. The same goes for someone who cancels from
   their bank or UPI app. While a failed renewal is being retried, cancelling
   ends Pro at once, so the retry can't charge them.
5. Deleting an account cancels every subscription it has immediately, before any
   data is deleted. If Razorpay can't be reached, the deletion doesn't start.

Once a day `checkOverdue` asks Razorpay about up to seven people on Pro whose
paid time ended more than four days ago, in case a webhook never arrived. With live keys in,
it also ends Pro that was bought with a test card. A payment from a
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

`/pricing` and the Plan card offer Pro as soon as step 5 is saved. Emptying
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

Use Razorpay **test** keys for steps 1–5, open `/pricing`, buy Pro with a test card,
and watch the page change to "You're on Pro". Then cancel in Profile and check it says
"Pro until …". While the keys are test ones the page says so, and the menu doesn't
offer Pro.

Switch to live keys only after that works:

1. In Razorpay's **live** mode, generate new keys and add the webhook again with a **new**
   secret. Test and live mode each have their own, and with the old secret Razorpay's test
   messages could still keep test accounts on Pro.
2. Store all three again (step 3).
3. Save the price once more on **Plans**: a Razorpay plan belongs to the keys that made it.
4. Buy Pro once with a real card, check **Webhooks** in the admin console shows the event,
   then cancel and refund it in Razorpay.

## Android app

Google Play requires Play Billing for subscriptions bought inside an app.
The Android app is therefore built without any way to buy Pro; people upgrade on
the website, and Pro then applies everywhere they sign in.

## Not verified here

- Razorpay isn't reachable from where this was built, so the webhook handling,
  signature checks and deletion-cancel were tested with Razorpay faked (`npm test`
  in `worker`), and so was buying on `/pricing` in a browser. Redo "Test mode first"
  after changing any of it.
