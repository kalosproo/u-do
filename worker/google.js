import { importPKCS8, SignJWT } from "jose";
import { askFromServer, databaseOn, refuse, savingPaused } from "./database.js";
import { project } from "./firestore.js";

const endpoint = "https://oauth2.googleapis.com/token";
let pending;
let expires = 0;

async function issue(env) {
  const account = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT);
  if (account.project_id !== project || account.client_email !== "udo-workers@u-do-0.iam.gserviceaccount.com")
    throw new Error("Wrong service identity");
  const key = await importPKCS8(account.private_key, "RS256");
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/cloud-platform" })
    .setProtectedHeader({ alg: "RS256", kid: account.private_key_id }).setIssuer(account.client_email)
    .setAudience(endpoint).setIssuedAt().setExpirationTime("5m").sign(key);
  const res = await fetch(endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error("Google authorization unavailable");
  const result = await res.json();
  if (!result.access_token) throw new Error("No Google authorization");
  expires = Date.now() + (result.expires_in - 120) * 1000;
  return result.access_token;
}

// Fixed Google endpoints only. No request-provided hosts, redirects or forwarded headers.
export async function googleFetch(env, url, init = {}) {
  const target = new URL(url);
  if (!["firestore.googleapis.com", "identitytoolkit.googleapis.com", "fcm.googleapis.com"].includes(target.host)
      || target.protocol !== "https:" || !target.pathname.startsWith("/v1/projects/" + project + "/"))
    throw new Error("Invalid Google API destination");
  if (target.host === "firestore.googleapis.com" && databaseOn(env)) return askFromServer(env, target, init);
  if (target.pathname.endsWith(":commit") && savingPaused(env)) return refuse(503, "Saving is paused for a few minutes.");
  if (!env.GOOGLE_SERVICE_ACCOUNT) throw new Error("Google integration unavailable");
  if (!pending || expires <= Date.now()) {
    expires = Infinity;
    pending = issue(env).catch(error => { expires = 0; throw error; });
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + await pending);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const result = await fetch(target, { signal: AbortSignal.timeout(15000), ...init, headers, redirect: "error" });
  if (result.status === 401) expires = 0;
  return result;
}
