import { createRemoteJWKSet, jwtVerify } from "jose";
import { computeOverview } from "../functions/src/admin/computeOverview.js";
import { firestore, project } from "./firestore.js";
import { authorizeAttempt } from "./auth.js";
import { reportError, listErrors } from "./errors.js";
import { askAssistant } from "./assistant.js";
export { AssistantMeter } from "./assistant.js";
export { AuthLimiter } from "./auth.js";
export { ErrorStore } from "./errors.js";

const keys = createRemoteJWKSet(new URL(
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
));

export function api(keySet = keys, send = fetch) {
  return async (request, env) => {
    const origin = request.headers.get("Origin");
    const headers = { "Cache-Control": "no-store", Vary: "Origin" };
    const reply = (status, data) => Response.json(data, { headers, status });
    const path = new URL(request.url).pathname;
    const consumer = ["/authorizeAuthAttempt", "/reportClientError", "/askAssistant"].includes(path);
    const allowed = consumer ? env.APP_ORIGINS : env.ADMIN_ORIGINS;
    if (!origin || !allowed?.split(",").map(s => s.trim()).includes(origin))
      return reply(403, { error: "Origin denied." });
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    headers["Access-Control-Allow-Methods"] = "POST";
    if (!consumer && !["/getAdminIdentity", "/getAdminOverview", "/listErrors"].includes(path))
      return reply(404, { error: "Unknown operation." });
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
    if (path === "/reportClientError") return serve(() => reportError(request, env, claims.sub));
    if (path === "/askAssistant") return serve(() => askAssistant(request, env, claims.sub, token));
    const role = claims.adminRole ?? "support";
    if (claims.admin !== true || claims.firebase?.sign_in_second_factor !== "totp" ||
        !["support", "admin", "owner"].includes(role))
      return reply(403, { error: "Administrator access and an authenticator code are required." });
    if (path === "/getAdminIdentity")
      return reply(200, { uid: claims.sub, email: claims.email ?? null, role });
    if (path === "/listErrors") return serve(() => listErrors(env));
    const overview = await computeOverview(firestore(token, send), { fromDate: date => date });
    const counts = [...Object.values(overview.users), ...Object.values(overview.subscriptions),
      ...Object.values(overview.payments), overview.growth];
    if (!counts.some(metric => metric.supported))
      return reply(503, { error: "Dashboard reads failed. Check Firestore rules and quota." });
    return reply(200, overview);
  };
}

export default { fetch: api() };
