import { createRemoteJWKSet, jwtVerify } from "jose";
import { computeOverview } from "../functions/src/admin/computeOverview.js";
import { firestore, project } from "./firestore.js";

const keys = createRemoteJWKSet(new URL(
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
));

export function api(keySet = keys, send = fetch) {
  return async (request, env) => {
    const origin = request.headers.get("Origin");
    const headers = { "Cache-Control": "no-store", Vary: "Origin" };
    const reply = (status, data) => Response.json(data, { headers, status });
    if (!origin || !env.ADMIN_ORIGINS?.split(",").map(s => s.trim()).includes(origin))
      return reply(403, { error: "Origin denied." });
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    headers["Access-Control-Allow-Methods"] = "POST";
    const path = new URL(request.url).pathname;
    if (!["/getAdminIdentity", "/getAdminOverview"].includes(path)) return reply(404, { error: "Unknown operation." });
    if (request.method === "OPTIONS") return new Response(null, { headers, status: 204 });
    if (request.method !== "POST") return reply(405, { error: "POST required." });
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
    const role = claims.adminRole ?? "support";
    if (claims.admin !== true || claims.firebase?.sign_in_second_factor !== "totp" ||
        !["support", "admin", "owner"].includes(role))
      return reply(403, { error: "Administrator access and an authenticator code are required." });
    if (path === "/getAdminIdentity")
      return reply(200, { uid: claims.sub, email: claims.email ?? null, role });
    const overview = await computeOverview(firestore(token, send), { fromDate: date => date });
    const counts = [...Object.values(overview.users), ...Object.values(overview.subscriptions),
      ...Object.values(overview.payments), overview.growth];
    if (!counts.some(metric => metric.supported))
      return reply(503, { error: "Dashboard reads failed. Check Firestore rules and quota." });
    return reply(200, overview);
  };
}

export default { fetch: api() };
