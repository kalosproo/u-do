import { buildRateKeys, EMAIL_POLICY, extractDomain, normalizeEmail } from "../functions/src/emailPolicy.js";

const { errorCodes, rateLimit } = EMAIL_POLICY;
const windowMs = rateLimit.windowSeconds * 1000;
const maxBytes = 4096;
const reply = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Bound the payload even when the sender doesn't provide a Content-Length.
async function readAttempt(request) {
  if (!request.body || Number(request.headers.get("Content-Length")) > maxBytes) return null;
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  for await (const chunk of request.body) {
    if (size + chunk.length > maxBytes) return null;
    bytes.set(chunk, size);
    size += chunk.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
}

// Never store the literal email, device ID or IP address in SQLite.
async function digest(key) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return new Uint8Array(bytes);
}

export async function authorizeAttempt(request, env) {
  if (request.method !== "POST") return reply(405, { error: "POST required." });
  const body = await readAttempt(request).catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body))
    return reply(400, { error: "Invalid request." });
  const { deviceId = "", mode, email } = body;
  if (typeof deviceId !== "string" || deviceId.length > 128)
    return reply(400, { error: "Invalid device ID." });

  let address = "";
  if (mode !== "google") {
    address = typeof email === "string" ? normalizeEmail(email) : "";
    if (address.length > 254 || !/^[^@\s]+@[^@\s]+$/.test(address))
      return reply(400, { policyCode: errorCodes.INVALID_EMAIL });
    const domain = extractDomain(address);
    if (EMAIL_POLICY.blockedDisposableDomains.includes(domain))
      return reply(403, { policyCode: errorCodes.DISPOSABLE_EMAIL_BLOCKED });
    if (EMAIL_POLICY.allowedProviders.length && !EMAIL_POLICY.allowedProviders.includes(domain))
      return reply(403, { policyCode: errorCodes.DOMAIN_NOT_ALLOWED });
  }

  // Cloudflare sets this on direct browser requests. Never trust a body IP or X-Forwarded-For.
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return reply(503, { error: "Client address unavailable." });
  const keys = buildRateKeys({ ip, deviceId, email: address })
    .filter(key => key !== "device:unknown-device");
  try {
    const limiter = env.AUTH_LIMITER.getByName("auth-attempts");
    const result = await limiter.fetch("https://limiter.internal/", {
      method: "POST", body: JSON.stringify(keys),
    });
    if (result.status === 429) return reply(429, { policyCode: errorCodes.RATE_LIMITED });
    if (result.ok) return reply(200, { ok: true });
  } catch {
    // Quota or storage failure isn't a policy rejection. Firebase enforces its own limits.
  }
  return reply(503, { error: "Attempt check unavailable." });
}

function limit(key) {
  if (key.startsWith("ip:")) return rateLimit.maxAttemptsPerIp;
  if (key.startsWith("email:")) return rateLimit.maxAttemptsPerEmail;
  return rateLimit.maxAttemptsPerDevice;
}

// One object keeps checks across all three dimensions atomic. No partially
// consumed counters when another dimension has already reached its limit.
export class AuthLimiter {
  constructor(state) {
    this.storage = state.storage;
    this.sql = state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS attempts (id BLOB PRIMARY KEY, n INTEGER, expires INTEGER) WITHOUT ROWID");
  }

  async fetch(request) {
    const keys = await request.json();
    const ids = await Promise.all(keys.map(digest));
    const now = Date.now();
    const allowed = this.storage.transactionSync(() => {
      const rows = ids.map(id =>
        this.sql.exec("SELECT n, expires FROM attempts WHERE id = ? AND expires > ?", id, now).toArray()[0]);
      if (rows.some((row, i) => row && row.n >= limit(keys[i]))) return false;
      for (const [i, id] of ids.entries()) {
        this.sql.exec(
          "INSERT OR REPLACE INTO attempts (id, n, expires) VALUES (?, ?, ?)",
          id, (rows[i]?.n ?? 0) + 1, rows[i]?.expires ?? now + windowMs,
        );
      }
      return true;
    });
    if (allowed && await this.storage.getAlarm() === null)
      await this.storage.setAlarm(now + windowMs);
    return new Response(null, { status: allowed ? 204 : 429 });
  }

  async alarm() {
    const now = Date.now();
    this.sql.exec("DELETE FROM attempts WHERE expires <= ?", now);
    if (this.sql.exec("SELECT 1 FROM attempts LIMIT 1").toArray().length)
      await this.storage.setAlarm(now + windowMs);
  }
}
