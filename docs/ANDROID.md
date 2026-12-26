# Android app

U.Do on Android is its own app, not a link to the website. The pages are inside
it, and the parts a web page can't do are written for the phone, in
[`android/`](../android):

| Part | Does |
| --- | --- |
| `Reminders.java` | Rings the reminders, on the minute, with the app closed and no internet |
| `FocusService.java` | The focus countdown in the notification shade; keeps the timer's sound playing in the background |
| `PhonePlugin.java` | What the pages can ask the phone for |
| `src/app/` | The pages' side of it. Left out of the website's build altogether |

It uses the same Firebase project as the website, so it is the same account and
the same data.

## How reminders reach the phone

Whenever tasks, habits, plans, exams or the reminder settings change while the
app is running, [`phoneReminders.js`](../src/utils/phoneReminders.js) works out
the coming week and hands it to the phone, which rings each one itself. The
wording and rhythm are the server's own, from `functions/src/notifications`.

- Something ticked on another device keeps ringing here until the app is next
  opened. That is why the repeats run only for the day it was last opened;
  later days get their opening round and the tasks that have a time.
- Friend requests come from the server, so they don't reach the app yet (see
  below).

## Build it

Needs Node 24, JDK 21 and the Android SDK (Android Studio installs the last two).
`.env` needs `VITE_FIREBASE_API_KEY`, as for the website.

```bash
npm ci
npm run build:app
cd android && ./gradlew assembleRelease
```

The app is `android/app/build/outputs/apk/release/app-release.apk`. For the Play
Store, `./gradlew bundleRelease` makes the `.aab` it asks for.

To release an update, raise `versionCode` and `versionName` in
`android/app/build.gradle` first. A website deploy does not change the app.

Then publish a GitHub release tagged `v<version>` with the file named
`U.Do-<version>.apk`, and set `APK_VERSION` in `src/services/install.js` to match.
The website's download buttons point at that file.

### The signing key

Android only installs an update signed with the same key as the app it replaces.
The key is not in the repository. Put its details in
`android/keystore.properties`, which git ignores:

```
storeFile=/path/to/u-do-upload.keystore
password=...
alias=udo
```

> **Keep the key and its password somewhere safe and private.** Without them,
> nobody can update an installed app: people would have to uninstall it first.

## Needs the Firebase project's owner

Both need the app registered once: Firebase Console → Project settings → Add app
→ Android, package `com.rahulmuttukuru.udo`, with the signing key's SHA-1
(`keytool -list -v -keystore u-do-upload.keystore`).

- **Sign in with Google.** Google refuses sign-ins from inside an app's pages, so
  the app needs Google's own Android sign-in. Until then, "Forgot password" gives
  a Google account a password for the same account.
- **Friend requests as notifications**, through Firebase Cloud Messaging, which
  also needs the functions to send to Android.

## Left out of the app on purpose

- **Ads.** AdSense is for websites; its rules don't allow it inside an app. AdMob
  is Google's version for apps.
- **Buying Pro.** Google Play requires its own billing for that. A plan bought on
  the website still shows.

## Play Store listing: what Google will ask for

| Asked for | Answer |
| --- | --- |
| Privacy policy URL | https://u-do-sigma.vercel.app/privacy |
| Account deletion | In-app: Profile → Delete account. Web: email the address in the privacy policy's "Who runs U.Do" section. |
| Data safety | Email and name; user content (tasks, habits, plans, finance entries); app activity counts; crash logs (no account id). Data is encrypted in transit; users can delete it. |
| Ads | No |
| Exact alarms (`USE_EXACT_ALARM`) | Task, planner and exam reminders at the time the person set |
| Foreground service (media playback) | The focus timer's sound and countdown |
| Target audience | 13+ |
