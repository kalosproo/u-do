#!/usr/bin/env node
/**
 * Turns on authenticator-app codes for the Firebase project, or removes a lost
 * phone from one account. Needs a service account key, like bootstrap-admin.mjs.
 *
 * Usage:
 *   npm install --prefix functions
 *   export GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/to/serviceAccount.json
 *   node scripts/admin-2fa.mjs on
 *   node scripts/admin-2fa.mjs reset you@example.com
 */

import { createRequire } from "node:module";

const [action, email] = process.argv.slice(2);
if (!(action === "on" || (action === "reset" && email)) || !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error("Set GOOGLE_APPLICATION_CREDENTIALS to your service account key path, then:\n  node scripts/admin-2fa.mjs on\n  node scripts/admin-2fa.mjs reset <email>");
  process.exit(1);
}

// The Functions package owns the Admin SDK dependency.
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp, applicationDefault } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
initializeApp({ credential: applicationDefault() });
const auth = getAuth();

try {
  if (action === "on") {
    await auth.projectConfigManager().updateProjectConfig({
      // One code either side of now, for a phone whose clock is a little off.
      multiFactorConfig: { providerConfigs: [{ state: "ENABLED", totpProviderConfig: { adjacentIntervals: 1 } }] },
    });
    console.log("Authenticator codes are on for this project.");
  } else {
    const user = await auth.getUserByEmail(email);
    await auth.updateUser(user.uid, { multiFactor: { enrolledFactors: null } });
    await auth.revokeRefreshTokens(user.uid);
    console.log(`Removed the authenticator from ${email}. They set up a new one at the next admin sign-in.`);
  }
  process.exit(0);
} catch (error) {
  console.error(`Failed: ${error.message}`);
  process.exit(1);
}
