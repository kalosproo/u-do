import { composeDeleted } from "../functions/src/email/accountCore.js";
import { googleFetch } from "./google.js";
import { eraseCalendar } from "./calendar.js";
import { runAccount } from "./accountCore.js";
import { mailService } from "./mail.js";
import { paymentService } from "./payments.js";

export function handleAccount(request, env, claims) {
  return runAccount(request, claims, (url, init) => googleFetch(env, url, init), {
    cancel: uid => paymentService(env).cancelAll(uid),
    async erase(uid) {
      await eraseCalendar(env, uid);
      const response = await env.AI_METER.getByName(uid).fetch("https://meter.internal/erase", { method: "DELETE" });
      if (response.status !== 204) throw new Error("Unable to clear usage.");
    },
    farewell(paid) {
      // An unconfirmed address may be someone else's, and isn't told that anyone paid.
      const known = paid && claims.email_verified === true;
      return mailService(env).news(claims.email, composeDeleted({ cancelled: known, paid: known }), "deleted:" + claims.sub);
    },
  });
}
