import { composeWelcome } from "../functions/src/email/accountCore.js";
import { googleFetch } from "./google.js";
import { mailService } from "./mail.js";
import { refreshUsage } from "./usageCore.js";

export function syncUsage(request, env, claims) {
  // Google sign-ups arrive confirmed. A password sign-up gets its welcome with the confirm link.
  return refreshUsage(request, claims, (url, init) => googleFetch(env, url, init), account =>
    account.emailVerified && mailService(env).news(account.email, composeWelcome(account.displayName), "welcome:" + claims.sub));
}
