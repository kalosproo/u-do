import { createHmac } from "node:crypto";
import { composeAccountEmail } from "../functions/src/email/accountCore.js";
import { composeBillingEmail } from "../functions/src/email/billingCore.js";
import { APP_URL } from "../functions/src/email/layout.js";
import { verifyUnsubscribe } from "../functions/src/email/emailCore.js";
import { googleFetch } from "./google.js";
import { digests } from "./mailDigest.js";

const accounts = "https://identitytoolkit.googleapis.com/v1/projects/u-do-0/accounts:";
const fs = "https://firestore.googleapis.com/v1/projects/u-do-0/databases/(default)/documents";
const enabled = env => env.EMAIL_ENABLED === "true" && env.GOOGLE_SERVICE_ACCOUNT &&
  env.RESEND_API_KEY?.startsWith("re_") && env.EMAIL_FROM?.includes("@") && env.EMAIL_LINK_SECRET?.length >= 16;
const valid = uid => typeof uid === "string" && /^[\w-]{1,128}$/.test(uid);
const result = sent => Response.json({ sent }, { headers: { "Cache-Control": "no-store" } });

// Per-address and per-IP limits plus a shared daily cap for all email types.
export class MailMeter {
  constructor(state) {
    this.store = state.storage;
    this.sql = this.store.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS mail (key TEXT PRIMARY KEY, untilMs INTEGER, n INTEGER)");
  }

  async fetch(request) {
    const keys = await request.json();
    const now = Date.now();
    const ok = this.store.transactionSync(() => {
      const changes = [];
      for (const [key, cap, duration] of keys) {
        const row = this.sql.exec("SELECT * FROM mail WHERE key=? AND untilMs>?", key, now).toArray()[0];
        if (row?.n >= cap) return false;
        changes.push([key, row?.untilMs ?? now + duration, (row?.n ?? 0) + 1]);
      }
      for (const args of changes) this.sql.exec("INSERT OR REPLACE INTO mail VALUES(?,?,?)", ...args);
      return true;
    });
    if (ok && await this.store.getAlarm() === null) await this.store.setAlarm(now + 3600000);
    return new Response(null, { status: ok ? 204 : 429 });
  }

  async alarm() {
    this.sql.exec("DELETE FROM mail WHERE untilMs<=?", Date.now());
    if (this.sql.exec("SELECT 1 FROM mail LIMIT 1").toArray().length)
      await this.store.setAlarm(Date.now() + 3600000);
  }
}

export function mailService(env, google = googleFetch, send = fetch) {
  const hash = value => createHmac("sha256", env.EMAIL_LINK_SECRET).update(value).digest("hex");
  async function reserve(address, ip) {
    const keys = [["day", 80, 86400000], ["month", 2000, 31 * 86400000]];
    if (address) keys.push([hash("addr:" + address), 3, 900000]);
    if (ip) keys.push([hash("ip:" + ip), 10, 900000]);
    return (await env.MAIL_METER.getByName("mail").fetch("https://mail.internal/", {
      method: "POST", body: JSON.stringify(keys),
    })).ok;
  }
  async function api(url, data) {
    const res = await google(env, url, { method: "POST", body: JSON.stringify(data) });
    if (!res.ok) throw new Error("Mail data unavailable");
    return res.json();
  }
  const lookup = async body => (await api(accounts + "lookup", body)).users?.[0];
  async function deliver(to, content, key, unsubscribe) {
    if (!enabled(env)) return false;
    const res = await send("https://api.resend.com/emails", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json", "Idempotency-Key": hash(key) },
      body: JSON.stringify({
        from: env.EMAIL_FROM, to: [to], subject: content.subject, html: content.html, text: content.text,
        headers: unsubscribe && { "List-Unsubscribe": "<" + unsubscribe + ">",
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }),
    });
    await res.body?.cancel();
    return res.ok;
  }
  async function account(kind, user) {
    if (!user?.email || user.disabled || (kind === "confirm" && user.emailVerified)) return true;
    const { oobLink } = await api(accounts + "sendOobCode", {
      requestType: kind === "confirm" ? "VERIFY_EMAIL" : "PASSWORD_RESET", returnOobLink: true,
      email: user.email, continueUrl: APP_URL + (kind === "confirm" ? "/" : "/login"),
    });
    if (!oobLink?.startsWith("https://")) return false;
    const first = kind === "confirm" && Date.now() - Number(user.createdAt) < 600000;
    return deliver(user.email, composeAccountEmail(first ? "first" : kind, oobLink), oobLink);
  }
  // News about something already done, so a failure here never undoes it.
  async function news(email, content, key) {
    try { return enabled(env) && !!email && await reserve(email.toLowerCase()) && await deliver(email, content, key); }
    catch { return false; }
  }
  // Only to a confirmed address, because these say what someone paid. Receipts skip the daily
  // cap of 80, which leaves them the rest of Resend's free 100.
  async function billing(uid, kind, data) {
    try {
      const user = enabled(env) && await lookup({ localId: [uid] });
      if (user?.email && user.emailVerified && !user.disabled)
        await deliver(user.email, composeBillingEmail(kind, data), [uid, kind, JSON.stringify(data)].join(":"));
    } catch { console.warn("Skipped a billing email after a data or delivery error."); }
  }
  async function handle(request, claims, ctx) {
    const url = new URL(request.url);
    // The link in the email (GET), or the mail app's own unsubscribe button (POST).
    if (url.pathname === "/emailUnsubscribe") {
      const uid = url.searchParams.get("u");
      if (!valid(uid) || !(env.EMAIL_LINK_SECRET?.length >= 16) ||
        !verifyUnsubscribe(uid, url.searchParams.get("s"), env.EMAIL_LINK_SECRET))
        return new Response("Invalid unsubscribe link.", { status: 400 });
      await api(fs + ":commit", { writes: [{ update: { name: fs.split("/v1/")[1] + "/emailPrefs/" + uid,
        fields: { daily: { booleanValue: false }, monthly: { booleanValue: false } } },
      updateMask: { fieldPaths: ["daily", "monthly"] }, currentDocument: { exists: true } }] });
      return new Response("Daily and monthly U.Do emails are off. You can turn them back on in your Profile.", { headers: { "Cache-Control": "no-store" } });
    }
    if (!enabled(env) || url.pathname !== "/sendAccountEmail" || request.method !== "POST") return result(false);
    const length = Number(request.headers.get("Content-Length"));
    if (!length || length > 2048) return result(false);
    const body = await request.json();
    const ip = request.headers.get("CF-Connecting-IP");
    if (!ip) return result(false);
    if (body.kind === "confirm" && valid(claims?.sub)) {
      const user = await lookup({ localId: [claims.sub] });
      if (!user?.email || !(await reserve(user.email.toLowerCase(), ip))) return result(false);
      return result(await account("confirm", user));
    }
    if (body.kind !== "reset" || typeof body.email !== "string" || !ctx?.waitUntil) return result(false);
    const email = body.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !(await reserve(email, ip))) return result(false);
    // Return before account lookup so response time and status reveal nothing about registration.
    ctx.waitUntil(lookup({ email: [email] }).then(user => account("reset", user)).catch(() => false));
    return result(true);
  }
  return { handle, news, billing, run: time => enabled(env) ? digests({ api, lookup, deliver, reserve, fs, secret: env.EMAIL_LINK_SECRET }, time) : undefined };
}

export async function handleMail(request, env, claims, ctx) {
  try { return await mailService(env).handle(request, claims, ctx); }
  catch {
    return new URL(request.url).pathname === "/emailUnsubscribe"
      ? new Response("Unable to update email settings. Try again later.", { status: 503 }) : result(false);
  }
}
export async function scheduledMail(env, ctx) {
  return mailService(env).run(ctx?.scheduledTime ?? Date.now());
}
