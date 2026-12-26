# U.Do's own database

The data can live on Cloudflare, inside the Worker we already run, instead of in Firestore. Sign-in and
notifications stay on Firebase. **It is off.** Until the switch, everything uses Firestore as before.

It answers the same requests as Firestore (`worker/database.js`), with the same privacy rules
(`worker/databaseRules.js`). A change to `firestore.rules` has to be made there too.
`worker/rules.test.js` runs the tests in `firestore.rules.test.mjs` against it.

The websites and the Android app (1.2 and later) ask the Worker which database is live and change over by
themselves. Android 1.1 only knows Firestore, and stops working at the switch.

## Before the switch

1. The Worker and both websites run this code, and people have Android 1.2.
2. Rehearse: admin → Settings → **Copy to the new database**, then **Check the copy**. Each reads every
   record once, out of Firestore's free 50,000 reads a day. Saves made in between show up as differences.

## The switch

Pick a quiet hour. It takes about ten minutes, and U.Do can't be used during them. An owner signs in to the
admin **first** and stays on Settings. The database refuses to go live unless step 3 found every record the
same within the last hour, so steps can't be skipped by accident. Merge nothing meanwhile.

Without a computer: instead of the `wrangler` commands, set the same names in Cloudflare → `udo-admin-api` →
Settings → Variables and Secrets, as plain text. Instead of the `firebase` command, paste
`firestore.locked.rules` into Firebase → Firestore → Rules and publish.

1. Pause the server's own saving and its scheduled jobs. In `worker/`:
   `npx wrangler deploy --var DATABASE_PAUSED:true`
2. Lock Firestore, so an open tab or an old app can't save where nobody will look. In the repository:
   `npx firebase deploy --only firestore:rules --config firebase.locked.json --project u-do-0`
   Save the live rules first if they differ from `firestore.rules`. The Firebase console keeps the old ones.
3. The owner presses **Copy to the new database**, then **Check the copy**. Go on only if it says all
   records match and to switch within the hour.
4. `npx wrangler deploy --var DATABASE_ENABLED:true --var DATABASE_PAUSED:false`
5. Try one account: reload, add a task, and look for it on another device.

If step 3 doesn't match, copy again. To give up instead: put the old rules back and deploy with
`--var DATABASE_PAUSED:false`. Nothing in Firestore was changed.

Changes made offline on a phone before the switch and not yet sent are lost, so ask people to open the app
with internet that day.

## Going back to Firestore

This keeps everything saved since the switch. It writes only what differs, out of Firestore's free 20,000
writes a day.

1. `npx wrangler deploy --var DATABASE_PAUSED:true` (`DATABASE_ENABLED` stays on).
2. The owner presses **Go back to Firebase**, then **Check the copy**. It should say all records match.
3. Put the old Firestore rules back.
4. `npx wrangler deploy --var DATABASE_ENABLED:false --var DATABASE_PAUSED:false`

Turning `DATABASE_ENABLED` off **without** step 2 loses everything saved since the switch.

## Restoring an earlier time

Cloudflare keeps 30 days of history. Admin → Settings → **Restore an earlier time** puts everyone back to
one moment since the switch, and gives a code that undoes it. Keep that code. It can't restore one person.

- Everything saved after that moment is removed, for everyone. It is for disasters.
- Accounts deleted after it are removed again at once, as the privacy page promises.
- Payments made after it are only in Razorpay. Send their webhooks again from Razorpay's dashboard.

Cloudflare doesn't offer this history on a developer's computer, so it is tested with a stand-in only. Try it
once on the real database, soon after the switch.

## Limits on the free plan

100,000 requests a day to the Worker, shared with everything else it does, 100,000 rows written a day and
5 GB. Past a daily limit the app can't load or save until 05:30 in India. Firestore pushed changes
between devices at once; this looks again when a tab is opened and every 5 minutes (30 seconds in the admin).
