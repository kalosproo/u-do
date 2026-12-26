import { createRemoteJWKSet, jwtVerify } from "jose";
import { computeOverview } from "../functions/src/admin/computeOverview.js";
import { firestore, project } from "./firestore.js";
import { authorizeAttempt } from "./auth.js";
import { askFromApp, askFromServer, databaseOn, personOf, savingPaused } from "./database.js";
import { reportError, listErrors } from "./errors.js";
import { askAssistant } from "./assistant.js";
import { googleFetch } from "./google.js";
import { handleCalendar } from "./calendar.js";
import { handleAccount } from "./account.js";
import { handleAdmin } from "./admin.js";
import { syncUsage } from "./usage.js";
import { testPush, scheduledPush } from "./push.js";
import { handleMail, scheduledMail } from "./mail.js";
import { handlePayment, checkOverdue } from "./payments.js";
export { CalendarStore } from "./calendar.js";
export { MailMeter } from "./mail.js";
export { AssistantMeter } from "./assistant.js";
export { AuthLimiter } from "./auth.js";
export { Database } from "./database.js";
export { ErrorStore } from "./errors.js";

const keys = createRemoteJWKSet(new URL(
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
));

const managedRoutes = new Set(["/listAdminUsers", "/findAdminUser", "/getAdminUserDetail",
  "/setAdminClaim", "/seedPlanLimits", "/backfillBilling", "/updatePlans", "/setUserPlan",
  "/cancelUserSubscription", "/setUserDisabled", "/moveDatabase", "/restoreDatabase"]);

async function currentAdmin(env, claims) {
  const result = await googleFetch(env, "https://identitytoolkit.googleapis.com/v1/projects/u-do-0/accounts:lookup",
    { method: "POST", body: JSON.stringify({ localId: [claims.sub] }) });
  if (!result.ok) throw new Error("Admin check unavailable");
  const account = (await result.json()).users?.[0];
  if (!account || account.disabled || account.localId !== claims.sub || !account.emailVerified ||
      Number(account.validSince || 0) > claims.auth_time) return false;
  const saved = JSON.parse(account.customAttributes || "{}");
  return saved.admin === true && saved.adminRole === claims.adminRole;
}

export function api(keySet = keys, send = fetch, verifyAdmin = currentAdmin) {
  return async (request, env, ctx) => {
    const origin = request.headers.get("Origin");
    const headers = { "Cache-Control": "no-store", Vary: "Origin" };
    const reply = (status, data) => Response.json(data, { headers, status });
    const path = new URL(request.url).pathname;
    if (path === "/calendarFeed" && request.method === "GET") return handleCalendar(request, env, null);
    if (path === "/emailUnsubscribe" && ["GET", "POST"].includes(request.method)) return handleMail(request, env, null, ctx);
    if (path === "/razorpayWebhook" && request.method === "POST") {
      // Razorpay hangs up after five seconds. The work still finishes.
      const done = handlePayment(request, env, null);
      ctx?.waitUntil(done);
      return done;
    }
    const consumer = ["/authorizeAuthAttempt", "/reportClientError", "/askAssistant", "/getCalendarFeedUrl",
      "/deleteMyAccount", "/signOutEverywhere", "/sendTestPush", "/syncUsage", "/sendAccountEmail",
      "/createProSubscription", "/confirmProSubscription", "/cancelProSubscription"].includes(path);
    // The app and the admin site both read and write here, once the database is switched on. Until then
    // they ask here whether it is (src/services/databaseSwitch.js).
    const database = path === "/database";
    const allowed = database ? env.APP_ORIGINS + "," + env.ADMIN_ORIGINS : consumer ? env.APP_ORIGINS : env.ADMIN_ORIGINS;
    if (!origin || !allowed?.split(",").map(s => s.trim()).includes(origin))
      return reply(403, { error: "Origin denied." });
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    headers["Access-Control-Allow-Methods"] = "POST";
    if (!consumer && !database && !managedRoutes.has(path) && !["/getAdminIdentity", "/getAdminOverview", "/listErrors"].includes(path))
      return reply(404, { error: "Unknown operation." });
    // The Android app asks before each kind of request. Remembering the answer saves it half of them.
    headers["Access-Control-Max-Age"] = "86400";
    if (request.method === "OPTIONS") return new Response(null, { headers, status: 204 });
    if (request.method !== "POST") return reply(405, { error: "POST required." });
    async function serve(run) {
      try {
        const result = await run();
        return new Response(result.body, {
          status: result.status, headers: { ...headers, "Content-Type": "application/json" },
        });
      } catch {
        return reply(503, { error: "Service temporarily unavailable." });
      }
    }
    if (path === "/authorizeAuthAttempt") return serve(() => authorizeAttempt(request, env));
    if (path === "/sendAccountEmail" && !request.headers.has("Authorization"))
      return serve(() => handleMail(request, env, null, ctx));
    if (database && !databaseOn(env)) return reply(404, { error: "This database isn't in use." });
    if (database && !request.headers.has("Authorization")) return serve(() => askFromApp(request, env));
    const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    let claims;
    try {
      const verified = await jwtVerify(token, keySet, {
        algorithms: ["RS256"], issuer: "https://securetoken.google.com/" + project,
        audience: project, requiredClaims: ["exp", "iat", "auth_time", "sub"],
      });
      claims = verified.payload;
      const now = Date.now() / 1000;
      if (!verified.protectedHeader.kid || claims.aud !== project ||
          typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128 ||
          claims.iat > now || !Number.isFinite(claims.auth_time) || claims.auth_time > now)
        throw new Error("Invalid claims");
    } catch {
      return reply(401, { error: "Sign in again." });
    }
    if (claims.sub.includes("/") || [".", ".."].includes(claims.sub)) return reply(401, { error: "Invalid account." });
    if (database) return serve(() => askFromApp(request, env, claims));
    const read = databaseOn(env) ? (url, init) => askFromServer(env, url, init, personOf(claims)) : send;
    if (path === "/reportClientError") return serve(() => reportError(request, env, claims.sub));
    if (path === "/askAssistant") return serve(() => askAssistant(request, env, claims.sub, token, read));
    if (path === "/getCalendarFeedUrl") return serve(() => handleCalendar(request, env, claims.sub));
    if (path === "/syncUsage") return serve(() => syncUsage(request, env, claims));
    if (path === "/sendTestPush") return serve(() => testPush(request, env, claims.sub));
    if (path === "/sendAccountEmail") return serve(() => handleMail(request, env, claims, ctx));
    if (path === "/deleteMyAccount" || path === "/signOutEverywhere")
      return serve(() => handleAccount(request, env, claims));
    if (["/createProSubscription", "/confirmProSubscription", "/cancelProSubscription"].includes(path))
      return serve(() => handlePayment(request, env, claims));
    const role = claims.adminRole ?? "support";
    if (claims.admin !== true || claims.firebase?.sign_in_second_factor !== "totp" ||
        !["support", "admin", "owner"].includes(role))
      return reply(403, { error: "Administrator access and an authenticator code are required." });
    if (env.GOOGLE_SERVICE_ACCOUNT) {
      try {
        if (!await verifyAdmin(env, claims)) return reply(403, { error: "Admin access changed. Sign in again." });
      } catch {
        return reply(503, { error: "Admin verification unavailable." });
      }
    }
    if (managedRoutes.has(path)) {
      if (!env.GOOGLE_SERVICE_ACCOUNT) return reply(503, { error: "Management is unavailable." });
      if (path === "/cancelUserSubscription") return serve(() => handlePayment(request, env, claims));
      return serve(() => handleAdmin(request, env, claims));
    }
    if (path === "/getAdminIdentity")
      return reply(200, { uid: claims.sub, email: claims.email ?? null, role,
        ...(env.GOOGLE_SERVICE_ACCOUNT ? { managed: true } : {}) });
    if (path === "/listErrors") return serve(() => listErrors(env));
    const overview = await computeOverview(firestore(token, read), { fromDate: date => date });
    const counts = [...Object.values(overview.users), ...Object.values(overview.subscriptions),
      ...Object.values(overview.payments), overview.growth];
    if (!counts.some(metric => metric.supported))
      return reply(503, { error: "Dashboard reads failed. Check Firestore rules and quota." });
    return reply(200, overview);
  };
}

export default {
  fetch: api(),
  async scheduled(event, env) {
    // While saving is paused nothing could note what was sent, and it would go out again.
    if (!env.GOOGLE_SERVICE_ACCOUNT || savingPaused(env)) return;
    if (event.cron === "* * * * *") await scheduledPush(env, event);
    if (event.cron === "*/10 * * * *") await scheduledMail(env, event);
    if (event.cron === "15 0 * * *") await checkOverdue(env);
  },
};
