# U.Do's own database

The data can live on Cloudflare, inside the Worker we already run, instead of in Firestore. Sign-in and
notifications stay on Firebase. **It is off.** Until the switch, everything uses Firestore as before.

It answers the same requests as Firestore (`worker/database.js`), with the same privacy rules
(`worker/databaseRules.js`). A change to `firestore.rules` has to be made there too.
`worker/rules.test.js` runs the tests in `firestore.rules.test.mjs` against it.

## Before the switch

1. Rahul agrees, and the Worker and both websites are deployed with this code.
2. Set `VITE_DATABASE=auto` on both Vercel projects and redeploy. Nothing changes yet: each site now asks
   the Worker which database is live.
3. Release a new Android app built with `VITE_DATABASE=auto npm run build:app`, and get people onto it.
   Version 1.1 only knows Firestore.
4. Rehearse: admin → Settings → **Copy to the new database**, then **Check the copy**. Each reads every
   record once, out of Firestore's free 50,000 reads a day. Saves made in between show up as differences.
5. Update the privacy page (`src/components/legal/PrivacyContent.jsx`) and its version. It says content is
   in Cloud Firestore, and that deleted accounts leave backups within 7 days. Cloudflare keeps 30 days.
6. Decide how to restore an old version, and how to go back. Neither is built. Cloudflare keeps 30 days of
   history, but asking for it takes a small owner action in `worker/database.js`.

## The switch

Pick a quiet hour. Nothing saved in Firestore after step 1 reaches the new database.

1. Publish Firestore rules that refuse every write, so no phone or website saves to the old place. The
   Worker's own writes skip the rules, so also turn off its scheduled jobs for these minutes.
2. **Copy to the new database**, then **Check the copy**. Go on only if it says all records match, apart
   from the copy's own line in the audit log.
3. Set `DATABASE_ENABLED = "true"` on the Worker and turn its scheduled jobs back on. The websites, the
   admin and phones change over the next time they are opened.
4. Try one account: add a task, reload, and look for it on another device.

Setting `DATABASE_ENABLED` back sends everyone to Firestore again, **without** anything saved since the
switch. Changes made offline on a phone before the switch and not yet sent stay in Firestore.

## Limits on the free plan

100,000 requests a day to the Worker, shared with everything else it does, 100,000 rows written a day and
5 GB. Past a daily limit the app can't load or save until 05:30 in India. Firestore pushed changes
between devices at once; this looks again when a tab is opened and every 5 minutes (30 seconds in the admin).
